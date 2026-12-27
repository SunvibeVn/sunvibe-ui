"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { type ApiResult, signedInUserId, useSession } from "@/features/auth/client";
import { LIST_PATH } from "@/features/lead-shared";
import { listFlash, tabDrafts, useDraftSessionSync, useSessionReturn } from "@/features/lead-shared/client";

import { type ChecklistUiError, toChecklistUiError } from "../../lib/checklist-ui-error";
import type { SavePlan } from "../../lib/checklist/autosave-flow";
import { afterNoAnswer, isUnanswered, type RetryState } from "../../lib/checklist/autosave-state";
import {
  type ChecklistDraft,
  checklistCorrectionKey,
  checklistDraftKey,
  checklistUnansweredKey,
  draftAfterAnswer,
  type DroppedEdit,
  dropSettledEdits,
  readChecklistDraft,
  readUnanswered,
  rebaseOtherDrafts,
  type UnansweredSave,
  withNotKept,
  writeChecklistDraft,
  writeUnanswered,
} from "../../lib/checklist/checklist-draft";
import { newClientId } from "../../lib/checklist/client-id";
import { type CommandEnd, type CommandFlow, createCommandFlow } from "../../lib/checklist/command-flow";
import { contextOf } from "../../lib/checklist/correction-rule";
import { inputOfContent, unitsOfInput } from "../../lib/checklist/group-input";
import { earlierChecklist, type EarlierChecklist } from "../../lib/checklist/page-notices";
import {
  createAnswerGate,
  forgetChecklist,
  forgetLeadDrafts,
  forgetRequalifications,
  type GoneScope,
  lockAll,
  lockForSubmit,
  lockGroup,
  NO_LOCKS,
  pageFailureStep,
  type PageMessage,
  type PanelLocks,
  unlockAll,
  readFailureEvent,
  readOrder,
  unlockGroup,
  viewEvent,
  type ViewEvent,
} from "../../lib/checklist/page-state";
import { knownSpaceCodes } from "../../lib/checklist/readiness-view";
import { touchedRisks } from "../../lib/checklist/risk-edit-state";
import { runDecision, runSubmit } from "../../lib/checklist/review-flow";
import type { DecisionResult } from "../../lib/checklist/review-model";

import {
  decideChecklist,
  getChecklist,
  saveChecklistGroup,
  submitChecklist,
  takeOverChecklist,
} from "../../services/checklists-api";
import {
  CHECKLIST_GROUP_PATHS,
  type ChecklistDecisionInput,
  type ChecklistGroupPath,
  type ChecklistSaveBody,
  type ChecklistTakeoverInput,
  type ChecklistView,
} from "../../types";
import { useSurveyCalls } from "../survey/survey-calls-context";
import type { ChecklistPageMessage, CommandOutcome } from "./checklist-context";

/** A page of a checklist that is on screen in this tab. One that was left goes on with its saves, but is not here. */
type OpenPage = {
  page: object;
  checklistId: string;
  userId: string;
  view(): ChecklistView | null;
  take(answer: ChecklistView, notKept: NotKeptEdits): void;
  /** Another page of the checklist was refused: this one reads again; `sends`: until then its own last read counts. */
  readAgain(sends: boolean): Promise<ChecklistView | null>;
};
const openPages = new Set<OpenPage>();
const pagesOf = (checklistId: string, userId: string | null) =>
  [...openPages].filter((page) => page.checklistId === checklistId && page.userId === userId);

type NotKeptEdits = Partial<Record<ChecklistGroupPath, DroppedEdit[]>>;
const withoutTexts = (named: NotKeptEdits): NotKeptEdits =>
  Object.fromEntries(
    Object.entries(named)
      .map(([group, edits]) => [group, edits.filter(({ relay }) => relay === undefined)] as const)
      .filter(([, edits]) => edits.length > 0),
  );

/**
 * What the server said of the access to a checklist, for every page of it in this tab, by user and checklist. A page that
 * was left goes on with its saves and its reads, and another page may know better by now (SV-158, SV-451).
 */
type Access = {
  /** How often the checklist was refused: what a page that was left read before that lets it send nothing more. */
  refusals: number;
  /** The newest read that succeeded: a refusal of an older one drops nothing. */
  answered: number;
  /** The checklist's own lead, once a read brought it; the address of a page may name another one. */
  leadId?: string;
  /** The page of the checklist that came on screen last, and how often that was another one than before. */
  onScreen?: object;
  changes?: number;
};
const accesses = new Map<string, Access>();
const accessOf = (userId: string | null, checklistId: string): Access => accesses.get(`${userId}:${checklistId}`) ?? { refusals: 0, answered: 0 };
const noteAccess = (userId: string | null, checklistId: string, change: Partial<Access>): void =>
  void accesses.set(`${userId}:${checklistId}`, { ...accessOf(userId, checklistId), ...change });
/** The reads of all pages, in the order they were sent. */
let readsSent = 0;

/**
 * The submits of this tab. The answer to one takes the drafts of the checklist along, so nothing is typed before it: on
 * the page of the press from the press on, on a page opened later once the submit has left (one opened before stops it).
 */
type Submit = { page: object; checklistId: string; userId: string | null; sent: boolean };
const submits = new Set<Submit>();
const submitWatchers = new Set<() => void>();
const tellSubmitWatchers = () => submitWatchers.forEach((watcher) => watcher());
const watchSubmits = (watcher: () => void) => {
  submitWatchers.add(watcher);
  return () => void submitWatchers.delete(watcher);
};
const noSubmit = () => false;
const submitsOf = (checklistId: string, userId: string | null) =>
  [...submits].filter((each) => each.checklistId === checklistId && each.userId === userId);
const isSubmitOut = (checklistId: string, userId: string | null) => submitsOf(checklistId, userId).some((each) => each.sent);

/** What a read answered: the checklist, or null with the result that says why not. */
type ReadResult = { view: ChecklistView | null; result: Awaited<ReturnType<typeof getChecklist>> | null };

const NO_CODES: ReadonlyMap<string, string> = new Map();

export type ChecklistLoad = { state: "loading" } | { state: "ready"; view: ChecklistView } | { state: "error"; error: ChecklistUiError };

/** Who sends a group save: the person with the Save button, the page by itself, or the page once more (AS-D7). */
export type SaveSender = "person" | "page" | "again";
/** Told of every save of the page, whoever sends it. */
type SaveWatcher = {
  sent(save: UnansweredSave, sender: SaveSender): void;
  ended(save: UnansweredSave, sender: SaveSender, end: CommandEnd): void;
};

/** What the page needs to save by itself (`use-autosave.ts`). */
export type AutosaveCommands = {
  flow: Pick<CommandFlow, "runIfFree" | "busy" | "onFree">;
  /** A submit of the checklist is on its way, or the read after it: nothing goes by itself beside it (AS-D11). */
  besideSubmit(): boolean;
  /** Resolves when no such submit is left. */
  submitEnded(): Promise<void>;
  /** The newest view for sends, also while the route is hidden; null: nothing may be sent. */
  view(): ChecklistView | null;
  /** The save that has no answer yet. */
  kept(): UnansweredSave | null;
  /** The tries of the kept save; null without one. */
  retry(): RetryState | null;
  /** Sends one automatic save, inside `runIfFree` only. */
  send(save: SavePlan): Promise<CommandEnd>;
  /** Tells `watcher` of every save from now on, also after the page was left. */
  watch(watcher: SaveWatcher): void;
  /** Sends the kept save once more, with the same body. */
  resend(): Promise<CommandEnd>;
  /** A read showed that the kept save was stored: what its answer would have done. */
  answeredBy(view: ChecklistView): void;
  /** `read`: what a read has just shown, which may not be on screen. */
  forgetKept(read?: ChecklistView | null): void;
  read(): Promise<ChecklistView | null>;
  /** The draft text that the page itself wrote for a group, once: the same text later is the person's. */
  takeWritten(group: ChecklistGroupPath): string | null;
  /** Grows at the end of every read, answered or not. */
  readEnds: number;
};

/** A kept save that was not tried since the page opened; a time that the server named still holds (AS-13). */
const untried = (save: UnansweredSave): RetryState => ({
  tries: 0,
  lastTryAt: Number.NEGATIVE_INFINITY,
  notBefore: save.notBefore,
  serverErrors: 0,
});

const ANSWERED: CommandEnd = { kind: "answered" };

const notStarted = (error: ChecklistUiError): CommandOutcome => ({ kind: "failed", error });

type PageFlowParts = { kept(): UnansweredSave | null; retry(): RetryState | null; resend(): Promise<CommandEnd> };

/**
 * The command flow of a page for one user: a command given under another sign-in never starts under this one (AS-16).
 * `connect` gives it the page's present functions.
 */
function createPageFlow(userId: string | null) {
  let page: PageFlowParts | null = null;
  const flow = createCommandFlow({
    kept: () => (page?.kept() ?? null) !== null,
    waitingFor429: () => (page?.retry()?.notBefore ?? 0) > performance.now(),
    sameUser: () => userId !== null && signedInUserId() === userId,
    resend: () => page?.resend() ?? Promise.resolve(ANSWERED),
  });
  return {
    userId,
    flow,
    connect(parts: PageFlowParts): void {
      page = parts;
    },
  };
}

/** The end of a submit, a takeover or a decision, for the commands behind it. */
function endOf(error: ChecklistUiError | null): CommandEnd {
  if (error === null) return ANSWERED;
  const unanswered = error.kind === "retry" || error.kind === "unavailable" || error.kind === "signed-out";
  return unanswered ? { kind: "unanswered", error } : { kind: "refused", error, group: null };
}

/** True when the server does not take the body as it is; an earlier try of it may have been stored all the same (AS-14h). */
const isNotAccepted = (result: ApiResult<unknown>): boolean =>
  !result.ok && result.kind === "http" && [400, 413, 422].includes(result.status);

/** True when the server answered that it does not take the body, in a way the page has no words for (413, a new 422). */
const isRefusedForGood = (result: ApiResult<unknown>) =>
  !result.ok && result.kind === "http" && result.status >= 400 && result.status < 500 && result.status !== 429;

/**
 * The screen a cascading G1 save was made on, per group (survey-checklist A-12). The server gives G1 and every group
 * that the save changed one time, so a group with that time went from the version sent along to the answer's. Another
 * group was moved by someone else, or by nobody: its drafts stay on the version they were typed on.
 */
function screenOfCascade(answer: ChecklistView, versions: UnansweredSave["versions"]): ChecklistView {
  const savedAt = answer.groups?.identification?.updatedAt;
  const groups = Object.fromEntries(
    CHECKLIST_GROUP_PATHS.map((group) => {
      const now = answer.groups?.[group];
      const moved = Boolean(savedAt) && now?.updatedAt === savedAt;
      return [group, { version: moved ? versions[group] : now?.version }];
    }),
  );
  return { groups } as ChecklistView;
}

/**
 * State and commands of the checklist page (survey-checklist spec 6.2, 6.3): the read in the browser, per-panel and
 * all-panel locks, answers applied only when they are not older than the screen (W16-27), the drafts of other groups
 * rebased after a G1 removal or scope switch, and the page-level outcomes (404 drops the checklist's data and what was
 * typed for its lead and goes back to the lead list; 403 and read-only reload into read-only; a 403 of that read hides
 * the checklist and keeps the edits). Its commands run one at a time (survey-checklist AS-D3); a save that has no answer
 * is kept with the drafts and goes again before the next one.
 */
export function useChecklist(urlLeadId: string, checklistId: string) {
  useDraftSessionSync();
  const { user } = useSession();
  const { getLeadSurvey } = useSurveyCalls();
  const router = useRouter();
  const userId = user?.userId ?? null;
  const [loaded, setLoaded] = useState<{ userId: string; value: ChecklistLoad } | null>(null);
  const [earlier, setEarlier] = useState<EarlierChecklist | null>(null);
  const [locks, setLocks] = useState<PanelLocks>(NO_LOCKS);
  const [message, setMessage] = useState<ChecklistPageMessage | null>(null);
  const [notKept, setNotKept] = useState<NotKeptEdits>({});
  /**
   * The codes of the spaces shown so far, for the edits of a space that was removed. They stay while the route is
   * hidden or its read is refused, as `notKept` and the drafts they name do, and show only beside those; a checklist
   * that is gone takes them.
   */
  const [spaceCodes, setSpaceCodes] = useState(NO_CODES);
  /** The view on screen, for merging answers that arrive later. */
  const viewRef = useRef<ChecklistView | null>(null);
  /**
   * The newest view for sends, and whose it is. It moves with the view on screen, but hiding the route leaves it: what
   * was typed goes when the page is left, and its answer moves this on, so the next save has the right version. A 403,
   * a page that is gone and a submit empty it; the next good read fills it again (survey-checklist AS-D13). `refusals`:
   * the count when it was set; it no longer holds once another page of the checklist was refused.
   */
  const sendsRef = useRef<{ userId: string; view: ChecklistView; refusals: number } | null>(null);
  const [answers, setAnswers] = useState<Partial<Record<ChecklistGroupPath, number>>>({});
  const [readEnds, setReadEnds] = useState(0);
  /** The tries of the kept save, by its id. */
  const retryRef = useRef<{ id: string; state: RetryState } | null>(null);
  /** The kept saves that this page ended itself. */
  const endedRef = useRef(new Set<string>());
  /** The draft texts this page wrote itself, by form: not typed by the person. */
  const writtenRef = useRef(new Map<string, string>());
  const watcherRef = useRef<SaveWatcher | null>(null);
  /** The end of the save that was sent in the present turn. */
  const turnEnd = useRef<CommandEnd>(ANSWERED);
  /** How many takeovers, submits, decisions and cascading saves hold every panel. */
  const allHolds = useRef(0);
  const newest = useRef(0);
  /**
   * Reads up to this number no longer say anything: this one, sent after them, has succeeded, or the page they were for
   * was left.
   */
  const settled = useRef(0);
  const live = useRef(false);
  /** This page among the open ones of the checklist. */
  const [thisPage] = useState(() => ({}));
  /** Closed while Next keeps the route hidden: a late answer never puts the checklist back (W16-32). */
  const [gate] = useState(createAnswerGate);
  /** Set by a 403 until a successful read says what the viewer may do (spec 6.3). */
  const lockedRef = useRef(false);
  /** Set while the read of the page is refused; the message of a command does not outlive it (SV-158). */
  const refusedRef = useRef(false);
  /** Counts the 403 and 404 answers of checklist calls: the photos' object URLs are revoked on each (survey-media 6.2). */
  const [accessLost, setAccessLost] = useState(0);
  /** `read` itself, for a read that asks for another one (SV-004: newer in some versions, older in others). */
  const rereadRef = useRef<() => Promise<ChecklistView | null>>(() => Promise.resolve(null));

  const sendView = useCallback(() => {
    const sends = sendsRef.current;
    return sends?.userId === userId && sends.refusals === accessOf(userId, checklistId).refusals ? sends.view : null;
  }, [userId, checklistId]);
  /** The server refused the checklist: the pages of it that were left send nothing more. */
  const refuseLeftPages = useCallback(
    () => noteAccess(userId, checklistId, { refusals: accessOf(userId, checklistId).refusals + 1 }),
    [userId, checklistId],
  );

  /** Applies a view event (`viewEvent`): the read, a save or takeover answer, a 403. True when the page reads again. */
  const dispatchView = useCallback(
    (event: ViewEvent): boolean => {
      if (userId === null) return false;
      const next = viewEvent({ view: viewRef.current, locked: lockedRef.current }, event);
      // A 403 locks editing even while the route is hidden; nothing is shown until it is shown again.
      lockedRef.current = next.state.locked;
      const sends = sendView();
      // Of a page that was left the read that follows decides (`refusedOutOfSight`): this may be about a command alone.
      if (live.current && (event.type === "forbidden" || event.type === "readForbidden")) refuseLeftPages();
      const nextSends = event.type === "answer" && sends === null ? null : viewEvent({ view: sends, locked: false }, event);
      const sendable = nextSends === null || next.state.locked ? null : nextSends.state.view;
      sendsRef.current = sendable === null ? null : { userId, view: sendable, refusals: accessOf(userId, checklistId).refusals };
      if (!gate.open()) return false;
      const { view } = next.state;
      const changed = view !== viewRef.current;
      viewRef.current = view;
      if (view !== null && changed) {
        setLoaded({ userId, value: { state: "ready", view } });
        setSpaceCodes((known) => knownSpaceCodes(known, view));
      }
      // A read older than an answer that came while the route was hidden is not what the next save stands on.
      return next.reload || (event.type === "read" && nextSends?.reload === true);
    },
    [userId, checklistId, gate, sendView, refuseLeftPages],
  );

  const leadIdRef = useRef(urlLeadId);
  /** What the drafts of this page are kept under: the checklist's own lead once it was read. */
  const pageKey = useCallback(() => {
    if (userId === null) return null;
    leadIdRef.current = sendsRef.current?.view.leadId ?? leadIdRef.current;
    return { userId, leadId: leadIdRef.current, checklistId };
  }, [userId, checklistId]);
  const kept = useCallback((): UnansweredSave | null => {
    const key = pageKey();
    return key === null ? null : readUnanswered(tabDrafts.get(checklistUnansweredKey(key)) ?? "");
  }, [pageKey]);
  const setKept = useCallback(
    (save: UnansweredSave | null) => {
      const key = pageKey();
      if (key === null) return;
      const before = kept();
      if (before !== null && before.id !== save?.id) endedRef.current.add(before.id);
      tabDrafts.set(checklistUnansweredKey(key), writeUnanswered(save));
    },
    [pageKey, kept],
  );
  const retry = useCallback((): RetryState | null => {
    const save = kept();
    if (save === null) return null;
    return retryRef.current?.id === save.id ? retryRef.current.state : untried(save);
  }, [kept]);
  const draftOf = useCallback(
    (group: ChecklistGroupPath): ChecklistDraft | null => {
      const key = pageKey();
      return key === null ? null : readChecklistDraft(tabDrafts.get(checklistDraftKey({ ...key, group })) ?? "");
    },
    [pageKey],
  );
  /** The draft store for what the page writes itself, which is no change by the person. */
  const [pageDrafts] = useState(() => ({
    get: tabDrafts.get,
    set(key: Parameters<typeof tabDrafts.set>[0], text: string) {
      writtenRef.current.set(key.form, text);
      tabDrafts.set(key, text);
    },
  }));
  const setDraft = useCallback(
    (group: ChecklistGroupPath, draft: ChecklistDraft | null) => {
      const key = pageKey();
      if (key === null) return;
      const text = draft === null ? "" : writeChecklistDraft(draft.version, draft.edits, draft.created, draft.touched);
      pageDrafts.set(checklistDraftKey({ ...key, group }), text);
    },
    [pageKey, pageDrafts],
  );
  /**
   * The kept save has ended and was not stored: what was put back meanwhile is no edit any more (AS-D4). Judged by the
   * newest content this tab knows: `read`, what it was sent from, or what another page of the checklist shows by now.
   */
  const forgetKept = useCallback(
    (read: ChecklistView | null = null) => {
      const group = kept()?.group;
      setKept(null);
      if (group === undefined) return;
      const known = [sendView(), read, ...pagesOf(checklistId, userId).map((page) => page.view())].filter((view) => view !== null);
      const draft = draftOf(group);
      if (draft === null || known.length === 0) return;
      const view = known.reduce((newest, next) => (readOrder(newest, next) === "older" ? newest : next));
      const stored = unitsOfInput(group, inputOfContent(group, view.groups?.[group]?.content, contextOf(view)));
      const left = dropSettledEdits(draft, stored);
      setDraft(group, { version: draft.version, ...left, touched: touchedRisks(left.edits, stored) });
    },
    [kept, setKept, draftOf, sendView, setDraft, checklistId, userId],
  );

  const holdAll = useCallback(() => {
    allHolds.current += 1;
    setLocks(lockAll);
  }, []);
  const releaseAll = useCallback(() => {
    allHolds.current -= 1;
    if (allHolds.current === 0) setLocks(unlockAll);
  }, []);

  const leave = useCallback((gone: GoneScope) => {
    if (userId === null) return;
    newest.current += 1;
    settled.current = newest.current;
    // The checklist is gone for this user (W16-32): its data goes, nothing stays in the hidden route. So does what was
    // typed for the lead; after a 404 that may be about one photo only, no more than this checklist and the reason of
    // a requalification (survey-schedule spec 6.2, SV-158).
    const ownLeadId = pageKey()?.leadId ?? urlLeadId;
    sendsRef.current = null;
    // Only from a page on screen: raised by one that was left, the count would also stop a page on screen, unasked.
    if (gone === "lead" && live.current) refuseLeftPages();
    for (const leadId of new Set([urlLeadId, ownLeadId, accessOf(userId, checklistId).leadId ?? ownLeadId])) {
      if (gone === "lead") {
        forgetLeadDrafts(tabDrafts, { userId, leadId });
        continue;
      }
      forgetChecklist(tabDrafts, { userId, leadId, checklistId });
      tabDrafts.clear({ userId, leadId, form: "surveyRequalify" });
    }
    viewRef.current = null;
    setLoaded(null);
    setSpaceCodes(NO_CODES);
    setNotKept({});
    // The answer to a save that left with the person moves nobody: they are on another page by now.
    if (!live.current) return;
    listFlash.set(userId, "leadNotFound");
    router.replace(LIST_PATH);
  }, [userId, urlLeadId, checklistId, router, pageKey, refuseLeftPages]);

  /**
   * A read of a page that was left was refused: nothing of it reaches the screen, and nothing more is sent before a read
   * succeeds. A page of the checklist that is on screen asks for itself, and its answer decides. Without one the server's
   * word on what was typed holds as it does for a page on screen (SV-158). After a newer read that succeeded
   * (`overtaken`) nothing typed is dropped; a 403 then stops this page only, a 404 the sends of every page that was left.
   */
  const refusedOutOfSight = useCallback(
    (error: ChecklistUiError, overtaken: boolean) => {
      if (userId === null || (error.kind !== "not-found" && error.kind !== "forbidden")) return;
      sendsRef.current = null;
      const onScreen = pagesOf(checklistId, userId).filter(({ page }) => page !== thisPage);
      const sending = onScreen.map((page) => page.view() !== null);
      if (!overtaken || error.kind === "not-found") refuseLeftPages();
      onScreen.forEach((page, index) => void page.readAgain(sending[index]));
      if (onScreen.length > 0 || overtaken) return;
      if (error.kind === "not-found") leave("lead");
      if (error.kind !== "forbidden") return;
      forgetRequalifications(tabDrafts, userId);
      dispatchView({ type: "readForbidden" });
    },
    [userId, checklistId, thisPage, leave, dispatchView, refuseLeftPages],
  );

  /**
   * Reads the checklist onto the screen; answers what the server said, also when a newer read takes the screen. A refusal
   * counts even while a newer read is on its way, which may never be answered: after a 403 the newer one can still show
   * the checklist, after a 404 the page has left and no read on its way counts.
   */
  const readResult = useCallback((): Promise<ReadResult> => {
    // A page that was left asks only for the person it was opened for (AS-16).
    if (userId === null || (!live.current && signedInUserId() !== userId)) return Promise.resolve({ view: null, result: null });
    const mine = ++newest.current;
    const sent = ++readsSent;
    return getChecklist(checklistId).then((result) => {
      const answer = { view: result.ok ? result.data : null, result };
      setReadEnds((count) => count + 1);
      const error = toChecklistUiError(result);
      const { answered } = accessOf(userId, checklistId);
      if (error === null) noteAccess(userId, checklistId, { answered: Math.max(answered, sent), ...(answer.view?.leadId && { leadId: answer.view.leadId }) });
      else if (!live.current) refusedOutOfSight(error, sent < answered);
      if (mine <= settled.current || !live.current) return answer;
      if (error === null) settled.current = mine;
      if (mine !== newest.current && error?.kind !== "forbidden" && error?.kind !== "not-found") return answer;
      if (error === null && result.ok) {
        // Also the message of a command that was still on its way when the read was refused.
        if (refusedRef.current) setMessage(null);
        refusedRef.current = false;
        if (dispatchView({ type: "read", view: result.data })) void rereadRef.current();
        // Nobody may write here any more: the save that had no answer is not sent again (survey-checklist AS-24).
        if (viewRef.current === result.data && result.data.editable !== true) forgetKept();
        return answer;
      }
      const failure = error ?? { kind: "retry" as const };
      if (failure.kind === "forbidden" || failure.kind === "not-found") setAccessLost((count) => count + 1);
      // This read decides; the 403 of a command may be about that command alone. It takes the checklist off the page; the
      // edits stay for when a read succeeds (SV-158).
      if (failure.kind === "forbidden") {
        forgetRequalifications(tabDrafts, userId);
        refusedRef.current = true;
        setEarlier(null);
      }
      dispatchView(readFailureEvent(failure));
      const step = pageFailureStep(failure);
      if (step.kind === "leave") leave("lead");
      else if (step.kind !== "session" && viewRef.current === null) setLoaded({ userId, value: { state: "error", error: failure } });
      return answer;
    });
  }, [userId, checklistId, dispatchView, leave, forgetKept, refusedOutOfSight]);
  const read = useCallback(async () => (await readResult()).view, [readResult]);

  useEffect(() => {
    rereadRef.current = read;
  }, [read]);

  useEffect(() => {
    if (userId === null) return;
    live.current = true;
    void read();
    return () => {
      live.current = false;
      settled.current = newest.current;
    };
  }, [userId, read]);

  // The page was left and opened again while a save of it was out: the answer of that save moves the drafts and only the
  // view of the page that sent it, so this one reads (survey-checklist AS-D13), also when its first read is still on its
  // way: the server may have answered that one before it stored the save.
  useEffect(() => {
    let before = kept()?.id ?? null;
    return tabDrafts.subscribe(() => {
      const now = kept()?.id ?? null;
      const gone = before !== null && now !== before && !endedRef.current.has(before);
      before = now;
      const showsOrReads = sendsRef.current !== null || newest.current > settled.current;
      if (gone && showsOrReads && signedInUserId() === userId) void read();
    });
  }, [kept, read, userId]);

  // Back after an outage the page stayed through (SV-191): the read says what the user may still see and do.
  useSessionReturn(() => void read());

  // Next keeps this route hidden (Activity) after navigating away and shows it again on Back: forget what it showed,
  // so a checklist the user can no longer see never shows again while the new read runs (W16-32), and the map of G1
  // mounts fresh (a Leaflet map cannot be shown again in its old container).
  useLayoutEffect(() => {
    gate.show();
    return () => {
      gate.hide();
      // Before the effect that says so: a refusal in between is one of a page that was left.
      live.current = false;
      newest.current += 1;
      settled.current = newest.current;
      viewRef.current = null;
      setLoaded(null);
      setEarlier(null);
      // The names of edits stay for the return; what the person typed about the owner does not (W16-45).
      setNotKept(withoutTexts);
    };
  }, [gate]);

  const view = loaded !== null && loaded.userId === userId && loaded.value.state === "ready" ? loaded.value.view : null;
  const viewLeadId = view?.leadId;

  // The earlier checklist of the cycle, for the starts-empty banner (BR-23): read once per lead.
  useEffect(() => {
    if (userId === null || !viewLeadId) return;
    let cancelled = false;
    void getLeadSurvey(viewLeadId, userId).then((result) => {
      const current = viewRef.current;
      if (cancelled || current === null) return;
      // A 403 here is for the read of the checklist to answer, as the 403 of a command (SV-158).
      if (toChecklistUiError(result)?.kind === "forbidden") void read();
      if (!result.ok) return;
      setEarlier(earlierChecklist(result.data ?? {}, current));
    });
    return () => {
      cancelled = true;
    };
  }, [getLeadSurvey, userId, viewLeadId, read]);

  /** A save or takeover answer: merged, read-only while a 403 lock holds, and read again when needed. */
  const merge = useCallback(
    (answer: ChecklistView) => {
      if (dispatchView({ type: "answer", view: answer })) void read();
    },
    [dispatchView, read],
  );

  const addNotKept = useCallback((group: ChecklistGroupPath, dropped: DroppedEdit[]) => {
    setNotKept((prev) => ({ ...prev, [group]: withNotKept(prev[group], dropped) }));
  }, []);
  const clearNotKept = useCallback((group: ChecklistGroupPath, { texts } = { texts: false }) => {
    setNotKept((prev) => ({ ...prev, [group]: texts ? [] : (prev[group] ?? []).filter(({ relay }) => relay !== undefined) }));
  }, []);

  // The answer to a save of a page that was left moves the drafts, so this one takes it in the same step: the screen is
  // never older than the person's own draft (SV-465). It reads all the same.
  useEffect(() => {
    if (userId === null) return;
    const take: OpenPage["take"] = (answer, named) => {
      dispatchView({ type: "answer", view: answer });
      for (const [group, edits] of Object.entries(named)) addNotKept(group as ChecklistGroupPath, edits);
    };
    const readAgain = (sends: boolean) => {
      const { refusals } = accessOf(userId, checklistId);
      if (sends && sendsRef.current !== null) sendsRef.current = { ...sendsRef.current, refusals };
      return rereadRef.current();
    };
    const page: OpenPage = { page: thisPage, checklistId, userId, view: sendView, take, readAgain };
    openPages.add(page);
    const { onScreen, changes = 0 } = accessOf(userId, checklistId);
    if (onScreen !== thisPage) noteAccess(userId, checklistId, { onScreen: thisPage, changes: changes + 1 });
    return () => void openPages.delete(page);
  }, [thisPage, checklistId, userId, sendView, dispatchView, addNotKept]);

  /**
   * The steps of the 200 of a save (survey-checklist AS-D4): what was typed since stays, on the answer's version; after a
   * G1 save that cascaded the other groups' drafts are rebased, and an unresolved conflict stays (spec 6.2). Drafts and
   * view change in one step, so no letter typed in between is laid over the old content.
   */
  const applySaved = useCallback(
    (save: UnansweredSave, answer: ChecklistView) => {
      const key = pageKey();
      if (key === null) return;
      flushSync(() => {
        const { draft, dropped } = draftAfterAnswer(draftOf(save.group), save.sent, save.group, answer, key.userId);
        setDraft(save.group, draft);
        const named: NotKeptEdits = dropped.length > 0 ? { [save.group]: dropped } : {};
        if (save.pressed) tabDrafts.clear(checklistCorrectionKey({ ...key, group: save.group }));
        if (save.cascade) {
          const keyOf = (group: ChecklistGroupPath) => checklistDraftKey({ ...key, group });
          const others = rebaseOtherDrafts(pageDrafts, keyOf, [screenOfCascade(answer, save.versions)], answer, key.userId);
          Object.assign(named, others);
        }
        // The person has left the page: the texts about the owner went with that (W16-45).
        for (const [group, edits] of Object.entries(gate.open() ? named : withoutTexts(named))) addNotKept(group as ChecklistGroupPath, edits);
        setKept(null);
        setMessage(null);
        merge(answer);
        for (const other of pagesOf(checklistId, userId)) if (other.page !== thisPage) other.take(answer, withoutTexts(named));
        setAnswers((prev) => ({ ...prev, [save.group]: (prev[save.group] ?? 0) + 1 }));
      });
    },
    [pageKey, draftOf, setDraft, pageDrafts, setKept, merge, addNotKept, checklistId, userId, thisPage, gate],
  );

  /** Reads again after a refusal of the page, with its message. */
  const readAfter = useCallback(
    (error: ChecklistUiError, refusal: PageMessage): Promise<ReadResult> => {
      // 403: no input stays editable while the page reads again, nor after a reload that fails (spec 6.3).
      if (error.kind === "forbidden") {
        setAccessLost((count) => count + 1);
        dispatchView({ type: "forbidden" });
      }
      setMessage(refusal);
      return readResult();
    },
    [dispatchView, readResult],
  );

  /**
   * A refusal the page answers itself; true when it was one (the caller only reports failure). `gone`: what a 404 is
   * about, the lead or its checklist for every command of this page.
   */
  const handlePageFailure = useCallback(
    async (error: ChecklistUiError, gone: GoneScope = "lead"): Promise<boolean> => {
      if (error.kind === "not-found") setAccessLost((count) => count + 1);
      const step = pageFailureStep(error);
      if (step.kind === "leave") {
        leave(gone);
        return true;
      }
      if (step.kind === "reload") {
        await readAfter(error, step.message);
        return true;
      }
      if (error.kind === "surveyor-ineligible") setMessage("surveyorIneligible");
      if (error.kind === "stale") await read();
      return step.kind === "session";
    },
    [leave, read, readAfter],
  );

  /**
   * The kept save is still one without an answer; it goes again when `result` allows it. `ofARead`: the server did answer
   * the save, with a refusal, and `result` is that of the read after it: no answer of 5xx to the save (AS-14g).
   */
  const keepWaiting = useCallback(
    (save: UnansweredSave, result: ApiResult<unknown>, ofARead = false) => {
      const next = afterNoAnswer(retry(), performance.now(), result);
      const state = ofARead ? { ...next, serverErrors: 0 } : next;
      retryRef.current = { id: save.id, state };
      setKept({ ...save, notBefore: state.notBefore });
    },
    [retry, setKept],
  );

  /**
   * An earlier try of a refused save may have been stored: a read says what is, before anything of the edit is dropped
   * (AS-D4). Null: it could not say, and the save stays without an answer. Otherwise the save is over, with the view read.
   */
  const endByARead = useCallback(
    async (save: UnansweredSave, refused: ApiResult<unknown>, reading: Promise<ReadResult>): Promise<Pick<ReadResult, "view"> | null> => {
      const { view, result } = await reading;
      if (kept()?.id !== save.id) return { view };
      if (view !== null) {
        forgetKept(view);
        return { view };
      }
      keepWaiting(save, result ?? refused, true);
      return null;
    },
    [kept, forgetKept, keepWaiting],
  );

  /** A save was stored after another page of the checklist had ended it: the page on screen reads what is stored now. */
  const readWhereOlder = useCallback(
    (group: ChecklistGroupPath, stored: ChecklistView) => {
      if (signedInUserId() !== userId) return;
      const versionIn = (view: ChecklistView) => view.groups?.[group]?.version ?? 0;
      for (const page of pagesOf(checklistId, userId)) {
        const shown = page.view();
        if (shown !== null && versionIn(shown) < versionIn(stored)) void page.readAgain(false);
      }
    },
    [checklistId, userId],
  );

  /**
   * The only sender of a group save. The save is kept from before it leaves until its answer (AS-D7b). An answer to a
   * save that is no longer kept writes nothing: the person signed out, the lead is gone, or another page ended it.
   */
  const sendKept = useCallback(
    async (save: UnansweredSave, sender: SaveSender): Promise<{ outcome: CommandOutcome; end: CommandEnd }> => {
      const failed = (error: ChecklistUiError, end: CommandEnd, refused = false) => ({
        outcome: { kind: "failed" as const, error, ...(refused ? { refused } : {}) },
        end,
      });
      const noAnswer = (error: ChecklistUiError) => failed(error, { kind: "unanswered", error });
      const other = kept();
      if (other !== null && other.id !== save.id) return noAnswer({ kind: "retry" });
      setKept(save);
      watcherRef.current?.sent(save, sender);
      const result = await saveChecklistGroup(checklistId, save.group, save.body);
      const stillKept = kept()?.id === save.id;
      if (result.ok) {
        if (stillKept) applySaved(save, result.data);
        else readWhereOlder(save.group, result.data);
        return { outcome: { kind: "saved" }, end: ANSWERED };
      }
      const failure = toChecklistUiError(result) ?? { kind: "retry" as const };
      if (isUnanswered(result)) {
        if (stillKept) keepWaiting(save, result);
        return noAnswer(failure);
      }
      if (failure.kind === "unavailable" || failure.kind === "signed-out") return noAnswer(failure);
      const step = pageFailureStep(failure);
      if (stillKept && failure.kind === "stale") {
        if ((await endByARead(save, result, readResult())) === null) return noAnswer({ kind: "retry" });
      } else if (stillKept && sender === "again" && step.kind === "reload") {
        if ((await endByARead(save, result, readAfter(failure, step.message))) === null) return noAnswer({ kind: "retry" });
      } else if (stillKept && sender === "again" && isNotAccepted(result)) {
        const over = await endByARead(save, result, readResult());
        if (over === null) return noAnswer({ kind: "retry" });
        await handlePageFailure(failure);
        // The group is newer: the person chooses between the versions, and the refusal holds nothing of that choice.
        // A page that was left shows no view, so the one just read counts too.
        const now = Math.max(...[over.view, sendView(), viewRef.current].map((view) => view?.groups?.[save.group]?.version ?? 0));
        if ((draftOf(save.group)?.version ?? now) < now) return failed({ kind: "stale" }, { kind: "refused", error: { kind: "stale" }, group: save.group });
      } else if (stillKept) {
        forgetKept();
        await handlePageFailure(failure);
      }
      const refused = failure.kind === "retry" && isRefusedForGood(result);
      return failed(failure, { kind: "refused", error: failure, group: save.group }, refused);
    },
    [checklistId, kept, setKept, applySaved, readWhereOlder, forgetKept, handlePageFailure, keepWaiting, endByARead, readResult, readAfter, draftOf, sendView],
  );

  const sendSave = useCallback(
    async (save: UnansweredSave, sender: SaveSender) => {
      const result = await sendKept(save, sender);
      watcherRef.current?.ended(save, sender, result.end);
      return result;
    },
    [sendKept],
  );

  const resend = useCallback(async (): Promise<CommandEnd> => {
    const save = kept();
    return save === null ? ANSWERED : (await sendSave(save, "again")).end;
  }, [kept, sendSave]);

  const [pageFlow, setPageFlow] = useState(() => createPageFlow(userId));
  if (userId !== null && pageFlow.userId !== userId) setPageFlow(createPageFlow(userId));
  const { flow } = pageFlow;
  useLayoutEffect(() => pageFlow.connect({ kept, retry, resend }), [pageFlow, kept, retry, resend]);

  const unansweredOf = useCallback(
    (save: Omit<SavePlan, "sent"> & Pick<UnansweredSave, "sent" | "pressed">): UnansweredSave => {
      const groups = sendView()?.groups;
      const versions = Object.fromEntries(CHECKLIST_GROUP_PATHS.map((group) => [group, groups?.[group]?.version]));
      return { ...save, id: newClientId(), versions, notBefore: 0 };
    },
    [sendView],
  );

  const turn = useCallback(
    async <T>(
      group: ChecklistGroupPath,
      run: (at: { view: ChecklistView; draft: ChecklistDraft | null }) => Promise<T>,
      giveUp: (error: ChecklistUiError) => T,
    ): Promise<T> => {
      setLocks((prev) => lockGroup(prev, group));
      try {
        return await flow.run({
          group,
          run: async () => {
            const view = sendView();
            if (view === null) return { value: giveUp({ kind: "forbidden" }), end: ANSWERED };
            turnEnd.current = ANSWERED;
            const value = await run({ view, draft: draftOf(group) });
            return { value, end: turnEnd.current };
          },
          giveUp,
        });
      } finally {
        setLocks((prev) => unlockGroup(prev, group));
      }
    },
    [flow, sendView, draftOf],
  );

  const save = useCallback(
    async <G extends ChecklistGroupPath>(group: G, body: ChecklistSaveBody[G], cascade: boolean): Promise<CommandOutcome> => {
      if (cascade) holdAll();
      try {
        const { edits, created } = draftOf(group) ?? { edits: {}, created: [] };
        const { outcome, end } = await sendSave(unansweredOf({ group, body, cascade, pressed: true, sent: { edits, created } }), "person");
        turnEnd.current = end;
        return outcome;
      } finally {
        if (cascade) releaseAll();
      }
    },
    [holdAll, releaseAll, draftOf, sendSave, unansweredOf],
  );

  /** A command of the whole page: every panel waits from the press until its end. */
  const withAll = useCallback(
    async <T extends CommandOutcome | DecisionResult>(send: () => Promise<T>, giveUp: (error: ChecklistUiError) => T): Promise<T> => {
      holdAll();
      const { refusals } = accessOf(userId, checklistId);
      try {
        return await flow.run<T>({
          group: null,
          run: async () => {
            // As a save in `turn`, except on screen without a refusal since the press: a submit empties `sendView` too, and
            // a decision may follow it.
            const refused = accessOf(userId, checklistId).refusals !== refusals;
            if (sendView() === null && (refused || !live.current)) return { value: giveUp({ kind: "forbidden" }), end: ANSWERED };
            const value = await send();
            return { value, end: endOf("error" in value ? value.error : null) };
          },
          giveUp,
        });
      } finally {
        releaseAll();
      }
    },
    [flow, holdAll, releaseAll, sendView, userId, checklistId],
  );

  const takeOver = useCallback(
    async (input: ChecklistTakeoverInput): Promise<CommandOutcome> => {
      const send = async (): Promise<CommandOutcome> => {
        const result = await takeOverChecklist(checklistId, input);
        const error = toChecklistUiError(result);
        if (error === null && result.ok && result.data.checklist) {
          setMessage(null);
          merge(result.data.checklist);
          return { kind: "saved" };
        }
        const failure = error ?? { kind: "retry" as const };
        if (failure.kind === "stale" || failure.kind === "not-allowed") {
          setMessage(failure.kind === "stale" ? "takeoverStale" : "takeoverNotAllowed");
          await read();
        } else {
          await handlePageFailure(failure);
        }
        return { kind: "failed", error: failure };
      };
      return withAll(send, notStarted);
    },
    [withAll, checklistId, merge, read, handlePageFailure],
  );

  /**
   * Submits the revision on screen (survey-checklist submission 6.1). Drafts of a frozen revision can never be saved, so
   * they go with the submit. A page of the checklist opened meanwhile may still show the draft: after the end it reads
   * what is stored now, as this one does when no answer said so, and the fields open after that. A server too busy to
   * take the submit stored nothing, so nobody reads then. A read that fails opens the fields too: the page would stay
   * closed for as long as the network is away.
   */
  const submit = useCallback(
    async (): Promise<CommandOutcome> => {
      const { changes } = accessOf(userId, checklistId);
      const mine: Submit = { page: thisPage, checklistId, userId, sent: false };
      submits.add(mine);
      tellSubmitWatchers();
      const release = () => {
        submits.delete(mine);
        tellSubmitWatchers();
      };
      /** The revision left the draft: what is typed for it can never be saved. */
      const dropTyped = (view: ChecklistView) => {
        setNotKept({});
        if (userId !== null) forgetChecklist(tabDrafts, { userId, leadId: view.leadId ?? urlLeadId, checklistId });
      };
      return withAll<CommandOutcome>(
        async () => {
          // Another page of the checklist came on screen since the press, and more may be typed there (AS-D13): the
          // person submits again, with what they see by then.
          if (accessOf(userId, checklistId).changes !== changes) return notStarted({ kind: "stale" });
          mine.sent = true;
          tellSubmitWatchers();
          return runSubmit({
            // Out of sight nothing is on screen: the newest view for sends has the version then, as for a save.
            send: () => submitChecklist(checklistId, { expectedVersion: (viewRef.current ?? sendView())?.version ?? 0 }),
            apply: (answer) => {
              setMessage(null);
              sendsRef.current = null;
              dropTyped(answer);
              merge(answer);
            },
            read,
            pageFailure: handlePageFailure,
          });
        },
        notStarted,
      ).then(
        (outcome) => {
          const busy = outcome.kind === "failed" && outcome.error.busy !== undefined;
          const unknown = outcome.kind === "failed" && !busy && endOf(outcome.error).kind === "unanswered";
          const reading = mine.sent && !busy && signedInUserId() === userId ? pagesOf(checklistId, userId).filter(({ page }) => unknown || page !== thisPage) : [];
          void Promise.all(reading.map((page) => page.readAgain(false)))
            .then((views) => {
              const taken = views.find((view) => view?.status !== undefined && view.status !== "DRAFT");
              if (unknown && taken && signedInUserId() === userId) dropTyped(taken);
            })
            .finally(release);
          return outcome;
        },
        (error: unknown) => {
          release();
          throw error;
        },
      );
    },
    [withAll, checklistId, userId, urlLeadId, merge, read, handlePageFailure, sendView, thisPage],
  );

  /** Sends a decision (survey-checklist submission 6.1); the sequence after a refusal is `runDecision`'s. */
  const decide = useCallback(
    async (input: ChecklistDecisionInput): Promise<DecisionResult> => {
      const send = async (): Promise<DecisionResult> => {
        const result = await runDecision({
          send: () => decideChecklist(checklistId, input),
          apply: (answer) => {
            setMessage(null);
            merge(answer);
          },
          read,
          // The read says the review ended; the tab keeps the form and says why.
          pageFailure: (error) => (error.kind === "review-not-allowed" ? read() : handlePageFailure(error)),
        });
        if (result.kind === "already-decided") setMessage("alreadyDecided");
        return result;
      };
      return withAll(send, (error) => ({ kind: "failed", error }));
    },
    [withAll, checklistId, merge, read, handlePageFailure],
  );

  const autosave = useMemo<AutosaveCommands>(
    () => ({
      flow,
      besideSubmit: () => isSubmitOut(checklistId, userId),
      submitEnded: () =>
        new Promise((resolve) => {
          const look = () => {
            if (isSubmitOut(checklistId, userId)) return;
            stop();
            resolve();
          };
          const stop = watchSubmits(look);
          look();
        }),
      view: sendView,
      kept,
      retry,
      send: async (plan) => (await sendSave(unansweredOf({ ...plan, pressed: false }), "page")).end,
      watch(watcher) {
        watcherRef.current = watcher;
      },
      resend,
      answeredBy(answer) {
        const save = kept();
        if (save !== null) applySaved(save, answer);
      },
      forgetKept,
      read,
      takeWritten(group) {
        const form = `checklist:${checklistId}:${group}`;
        const text = writtenRef.current.get(form) ?? null;
        writtenRef.current.delete(form);
        return text;
      },
      readEnds,
    }),
    [flow, sendView, kept, retry, sendSave, unansweredOf, resend, applySaved, forgetKept, read, checklistId, readEnds, userId],
  );

  const submitHolds = useCallback(
    () => submitsOf(checklistId, userId).some((each) => each.sent || each.page === thisPage),
    [checklistId, userId, thisPage],
  );
  const submitting = useSyncExternalStore(watchSubmits, submitHolds, noSubmit);

  const load: ChecklistLoad = loaded !== null && loaded.userId === userId ? loaded.value : { state: "loading" };
  return {
    userId,
    load,
    earlier,
    locks: submitting ? lockForSubmit(locks) : locks,
    message,
    spaceCodes,
    notKept,
    addNotKept,
    clearNotKept,
    turn,
    save,
    answers,
    commands: autosave,
    takeOver,
    submit,
    decide,
    fail: handlePageFailure,
    reload: read,
    accessLost,
  };
}
