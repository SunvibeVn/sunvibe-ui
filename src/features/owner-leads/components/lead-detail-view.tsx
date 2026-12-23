"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ForbiddenNotice, useSession } from "@/features/auth/client";
import { EligibilitySection } from "@/features/brokerage-agreement";
import { IntakeSection } from "@/features/inventory-intake";
import { type LeadDetail, type LeadSummary, LIST_PATH } from "@/features/lead-shared";
import { lastListUrl, listFlash, tabDrafts } from "@/features/lead-shared/client";
import { type ChecklistStarted, type SurveyCommandResult, toSurveyUiError } from "@/features/surveys";
import {
  forgetLeadDrafts,
  forgetRequalifications,
  SurveyPanelProvider,
  SurveySection,
  type SurveyState,
} from "@/features/surveys/client";

import { add, isBusy, remove } from "../lib/command-lock";
import { detailFailureAction } from "../lib/detail-failure";
import {
  applyChecklistStart,
  applySurveyCommandResult,
  mergeNoteResult,
  mergeSummary,
  surveyActivity,
} from "../lib/detail-merge";
import { type LeadUiError, toLeadUiError, withCorrelation } from "../lib/lead-ui-error";
import { viewerOf } from "../lib/viewer";
import { getLead, getLeadSurvey } from "../services/owner-leads-api";
import type { LeadNoteResult } from "../types";

import { LeadAsset } from "./lead-asset";
import { LeadContact } from "./lead-contact";
import { LeadDetailHeader } from "./lead-detail-header";
import { type CommandSource, type LeadDetailController, LeadDetailProvider } from "./lead-detail-context";
import { LeadDuplicates } from "./lead-duplicates";
import { LeadHistory } from "./lead-history";
import { LeadSurveyProvider } from "./lead-survey-provider";
import { useLeadHistory } from "./use-lead-history";

/** A detail answer, for one user and one lead. */
type Loaded = { userId: string; leadId: string; lead: LeadDetail };
type Problem = { userId: string; leadId: string; error: LeadUiError };
/** The survey block, for one user and one lead. */
type SurveyLoaded = { userId: string; leadId: string; survey: SurveyState };

const NO_ITEMS: readonly never[] = [];

function DetailSkeleton() {
  const t = useTranslations("OwnerLeads");
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <span className="sr-only">{t("detail.loading")}</span>
      {[0, 1, 2].map((block) => (
        <div key={block} aria-hidden className="h-32 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
      ))}
    </div>
  );
}

function LoadProblem({ error, onRetry }: { error: LeadUiError; onRetry: () => void }) {
  const t = useTranslations("OwnerLeads");
  return (
    <div className="space-y-3">
      <Alert tone="error">
        <p>{t("errors.loadFailed")}</p>
        {error.correlationId !== undefined && (
          <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: error.correlationId })}</p>
        )}
      </Alert>
      <Button variant="secondary" onClick={onRetry}>
        {t("errors.retry")}
      </Button>
    </div>
  );
}

/**
 * The staff lead detail (spec 5.4). Read in the browser only: one `GET` of the lead, of its survey block and of the
 * newest page of its History (SV-055) per open of the page (C-36). The effect runs again when the route is shown after
 * being hidden (Activity), and an answer for another user, another lead, a hidden page or an older call is dropped. A
 * 404 goes back to the list with a one-shot notice (C-37); a 403 shows the forbidden notice in place, without lead data
 * (spec 5.2). "Back to leads" returns to the list URL this user last saw in this tab (CR-10). The parts below get the
 * lead and the commands through `useLeadDetail()`, the Survey section through `useSurveyPanel()`.
 */
export function LeadDetailView({ leadId }: { leadId: string }) {
  const t = useTranslations("OwnerLeads");
  const { user } = useSession();
  const router = useRouter();
  const userId = user?.userId ?? null;
  const roles = user?.roles;
  const viewer = useMemo(() => viewerOf(roles ?? []), [roles]);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The parts with a command on its way (CR-2: one command at a time on the page). */
  const [busySources, setBusySources] = useState<readonly CommandSource[]>([]);
  const setBusy = useCallback((source: CommandSource, busy: boolean) => {
    setBusySources((prev) => (busy ? add(prev, source) : remove(prev, source)));
  }, []);
  const [surveyLoaded, setSurveyLoaded] = useState<SurveyLoaded | null>(null);
  /**
   * The user and lead the page is showing now; null while the route is hidden or after a 403. Answers for anything else
   * are dropped.
   */
  const live = useRef<{ userId: string; leadId: string } | null>(null);
  /**
   * Number of the newest load; an older answer is dropped. No refusal is lost with it: overlapping loads of one lead
   * share a request (`getLead`), so the newest gets that answer too. The same holds for the survey block below.
   */
  const newest = useRef(0);
  /** Number of the newest survey read; an older answer is dropped. */
  const newestSurvey = useRef(0);
  const {
    history,
    open: openHistory,
    forget: forgetHistory,
    refresh: refreshHistory,
    loadOlder: loadOlderHistory,
    add: addToHistory,
  } = useLeadHistory(userId, leadId);

  const leaveToList = useCallback(() => {
    if (userId === null) return;
    // The lead is gone for this user (404, e.g. reassigned away): forget it and its survey block, so the route Next
    // keeps hidden (Activity) holds none of its data and never shows it again (survey-schedule BR-1, US-2 AC-3).
    // Reads still on their way are dropped too, so none puts the data back after this.
    newest.current += 1;
    newestSurvey.current += 1;
    setLoaded(null);
    setSurveyLoaded(null);
    forgetHistory();
    // Everything typed for it goes too, the checklist edits included (SV-158): nothing of that can be sent any more.
    forgetLeadDrafts(tabDrafts, { userId, leadId });
    // In memory, before the redirect: the address bar keeps no lead id and the list shows the notice once.
    listFlash.set(userId, "leadNotFound");
    router.replace(LIST_PATH);
  }, [userId, leadId, router, forgetHistory]);

  /**
   * Shows the forbidden notice: the user's role no longer opens leads. The reasons typed for a requalification cannot
   * be sent any more, so they are dropped (SV-158). The page forgets the lead and shows none until it is opened again: a
   * read or a command still on its way was allowed a moment earlier, and none of them puts the lead back on screen.
   */
  const showForbidden = useCallback(
    (error: LeadUiError) => {
      if (userId === null) return;
      live.current = null;
      setLoaded(null);
      setSurveyLoaded(null);
      forgetHistory();
      forgetRequalifications(tabDrafts, userId);
      setProblem({ userId, leadId, error });
    },
    [userId, leadId, forgetHistory],
  );

  const load = useCallback((): Promise<boolean> => {
    if (userId === null) return Promise.resolve(false);
    const mine = ++newest.current;
    return getLead(leadId, userId).then((result) => {
      const now = live.current;
      if (mine !== newest.current || now === null || now.userId !== userId || now.leadId !== leadId) return false;

      const error = toLeadUiError(result);
      if (error === null && result.ok) {
        setLoaded({ userId, leadId, lead: result.data });
        setProblem(null);
        return true;
      }
      const failure: LeadUiError = error ?? { kind: "retry" };
      switch (detailFailureAction(failure)) {
        case "leave-to-list":
          leaveToList();
          break;
        case "forbidden":
          showForbidden(failure);
          break;
        case "problem":
          setProblem({ userId, leadId, error: failure });
          break;
        case "session":
          // The session screens (RequireSession) answer these; the page keeps what it has and the drafts.
          break;
      }
      return false;
    });
  }, [userId, leadId, leaveToList, showForbidden]);

  /**
   * Reads the survey block (spec 6.1). A 404 leaves for the list and a 403 shows the forbidden notice, like the detail
   * (survey-schedule spec 6.7); the session states are answered by the session screens; any other failure shows in the
   * Survey section with a retry, the rest of the page stays.
   */
  const loadSurvey = useCallback((): Promise<void> => {
    if (userId === null) return Promise.resolve();
    const mine = ++newestSurvey.current;
    return getLeadSurvey(leadId, userId).then((result) => {
      const now = live.current;
      if (mine !== newestSurvey.current || now === null || now.userId !== userId || now.leadId !== leadId) return;
      const error = toSurveyUiError(result);
      if (error === null && result.ok) {
        setSurveyLoaded({ userId, leadId, survey: { state: "ready", block: result.data ?? {} } });
        return;
      }
      const failure = error ?? { kind: "retry" as const };
      if (failure.kind === "not-found") {
        leaveToList();
      } else if (failure.kind === "forbidden") {
        showForbidden(withCorrelation<LeadUiError>({ kind: "forbidden" }, failure.correlationId));
      } else if (failure.kind !== "signed-out" && failure.kind !== "unavailable") {
        setSurveyLoaded({ userId, leadId, survey: { state: "error", error: failure } });
      }
    });
  }, [userId, leadId, leaveToList, showForbidden]);

  const reloadSurvey = useCallback((): Promise<void> => {
    setSurveyLoaded((prev) =>
      prev !== null && prev.userId === userId && prev.leadId === leadId ? { ...prev, survey: { state: "loading" } } : prev,
    );
    return loadSurvey();
  }, [userId, leadId, loadSurvey]);

  /**
   * Ends a read of the History: a 404 leaves for the list and a 403 shows the forbidden notice, like the detail; any
   * other failure shows in the History section with a retry, the rest of the page stays.
   */
  const endHistoryRead = useCallback(
    (read: Promise<LeadUiError | null>): Promise<void> =>
      read.then((error) => {
        if (error === null || userId === null) return;
        const action = detailFailureAction(error);
        if (action === "leave-to-list") leaveToList();
        else if (action === "forbidden") showForbidden(error);
      }),
    [userId, leaveToList, showForbidden],
  );

  /**
   * The detail, the survey block and the newest History page again, in parallel (C-36, A-23). It ends when the detail and
   * the History did, so a command shows its row before it says that it is saved; true when the detail answer was applied.
   */
  const reload = useCallback(async (): Promise<boolean> => {
    const detail = load();
    void loadSurvey();
    await endHistoryRead(refreshHistory());
    return detail;
  }, [load, loadSurvey, endHistoryRead, refreshHistory]);

  useEffect(() => {
    if (userId === null) return;
    live.current = { userId, leadId };
    void load();
    void loadSurvey();
    void endHistoryRead(openHistory());
    return () => {
      live.current = null;
    };
  }, [userId, leadId, load, loadSurvey, endHistoryRead, openHistory]);

  // Next keeps this route hidden (Activity) after navigating away and shows it again on Back: forget what it showed,
  // so a lead reassigned meanwhile never shows its contact or appointment again while the new read runs (BR-1).
  useLayoutEffect(
    () => () => {
      setLoaded(null);
      setSurveyLoaded(null);
      forgetHistory();
    },
    [forgetHistory],
  );

  const applySurveyResult = useCallback(
    (result: SurveyCommandResult) => {
      if (result === null || result === undefined) return;
      setLoaded((prev) =>
        prev !== null && prev.userId === userId && prev.leadId === leadId
          ? { ...prev, lead: applySurveyCommandResult(prev.lead, result) }
          : prev,
      );
      if (result.historyEntry) void endHistoryRead(addToHistory(surveyActivity(result.historyEntry)));
      const block = result.survey;
      // A command that answers after the route was hidden (Back while saving) leaves nothing in the hidden route.
      if (live.current === null) return;
      if (block !== null && block !== undefined && userId !== null) {
        setSurveyLoaded({ userId, leadId, survey: { state: "ready", block } });
      }
    },
    [userId, leadId, addToHistory, endHistoryRead],
  );

  const applyChecklistStarted = useCallback(
    (result: ChecklistStarted) => {
      setLoaded((prev) =>
        prev !== null && prev.userId === userId && prev.leadId === leadId
          ? { ...prev, lead: applyChecklistStart(prev.lead, result) }
          : prev,
      );
      if (result.historyEntry) void endHistoryRead(addToHistory(surveyActivity(result.historyEntry)));
    },
    [userId, leadId, addToHistory, endHistoryRead],
  );

  const applyNoteResult = useCallback(
    (result: LeadNoteResult, replayed = false) => {
      setLoaded((prev) =>
        prev !== null && prev.userId === userId && prev.leadId === leadId
          ? { ...prev, lead: mergeNoteResult(prev.lead, result) }
          : prev,
      );
      if (result.activity && !replayed) void endHistoryRead(addToHistory(result.activity));
    },
    [userId, leadId, addToHistory, endHistoryRead],
  );

  const applyCommandResult = useCallback(
    (summary: LeadSummary) => {
      setLoaded((prev) =>
        prev !== null && prev.userId === userId && prev.leadId === leadId
          ? { ...prev, lead: mergeSummary(prev.lead, summary) }
          : prev,
      );
    },
    [userId, leadId],
  );

  if (userId === null) return null;

  const busy = isBusy(busySources);
  const survey: SurveyState =
    surveyLoaded !== null && surveyLoaded.userId === userId && surveyLoaded.leadId === leadId
      ? surveyLoaded.survey
      : { state: "loading" };

  const current = loaded !== null && loaded.userId === userId && loaded.leadId === leadId ? loaded : null;
  const failure = problem !== null && problem.userId === userId && problem.leadId === leadId ? problem.error : null;
  const retry = () => {
    void load();
    if (history !== null && history.failed !== null) void endHistoryRead(refreshHistory());
  };

  // In-memory, per user (dropped on sign-out or a user change); the plain list when this tab saw none.
  const backHref = lastListUrl.get(userId) ?? LIST_PATH;
  // A violet pill at 90% opacity with a back arrow (owner 2026-10-23); white on it stays above 5:1 on the page
  // background. Full violet on hover.
  const back = (
    <Link
      href={backHref}
      prefetch={false}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-violet-600/90 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
    >
      <ArrowLeftIcon size={16} />
      {t("detail.back")}
    </Link>
  );

  if (failure?.kind === "forbidden") {
    // 403 (E-2): the forbidden notice in place of the lead; nothing of the lead stays on screen.
    return (
      <div className="space-y-4">
        {back}
        <ForbiddenNotice />
        {failure.correlationId !== undefined && (
          <p className="text-xs text-slate-500">{t("errors.supportCode", { correlationId: failure.correlationId })}</p>
        )}
      </div>
    );
  }

  if (current === null) {
    return (
      <div className="space-y-4">
        {back}
        <div aria-live="polite">
          {failure === null ? <DetailSkeleton /> : <LoadProblem error={failure} onRetry={retry} />}
        </div>
      </div>
    );
  }

  const controller: LeadDetailController = {
    userId,
    leadId,
    lead: current.lead,
    version: current.lead.version,
    viewer,
    survey,
    reloadSurvey,
    applySurveyResult,
    applyChecklistStarted,
    reload,
    applyNoteResult,
    applyCommandResult,
    busy,
    setBusy,
    leaveToList,
  };

  return (
    <LeadDetailProvider value={controller}>
      <div className="space-y-4">
        {back}
        {failure !== null && <LoadProblem error={failure} onRetry={retry} />}
        {/*
          From `xl` up a 2x2 grid whose rows share one height (owner 2026-10-23, D-1 in the order of D-6): the lead |
          Potential duplicates, then Owner contact | Property. Narrower, the cards stack at full width (a half card of
          a 1024px screen is too narrow for its fields). The DOM follows the visual order, so Tab and a screen reader
          do too, and the lead block with the page h1 comes first.
        */}
        <div className="grid gap-4 xl:grid-cols-2">
          <LeadDetailHeader />
          <LeadDuplicates candidates={current.lead.duplicateCandidates ?? NO_ITEMS} />
          <LeadContact lead={current.lead} />
          <LeadAsset lead={current.lead} />
        </div>
        <SurveyPanelProvider value={controller}>
          <LeadSurveyProvider>
            <SurveySection />
          </LeadSurveyProvider>
        </SurveyPanelProvider>
        <IntakeSection leadId={leadId} refreshKey={current.lead.version} />
        <EligibilitySection leadId={leadId} refreshKey={current.lead.version} />
        <LeadHistory
          history={history}
          onOlder={() => void endHistoryRead(loadOlderHistory())}
          onRetry={() => endHistoryRead(refreshHistory())}
        />
      </div>
    </LeadDetailProvider>
  );
}
