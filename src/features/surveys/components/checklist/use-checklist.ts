"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useSession } from "@/features/auth/client";
import { LIST_PATH } from "@/features/lead-shared";
import { listFlash, tabDrafts, useDraftSessionSync, useSessionReturn } from "@/features/lead-shared/client";

import { type ChecklistUiError, toChecklistUiError } from "../../lib/checklist-ui-error";
import { checklistDraftKey, type DroppedEdit, rebaseOtherDrafts } from "../../lib/checklist/checklist-draft";
import { earlierChecklist, type EarlierChecklist } from "../../lib/checklist/page-notices";
import {
  createAnswerGate,
  forgetChecklist,
  forgetLeadDrafts,
  forgetRequalifications,
  type GoneScope,
  lockAll,
  lockGroup,
  NO_LOCKS,
  pageFailureStep,
  type PanelLocks,
  unlockAll,
  readFailureEvent,
  unlockGroup,
  viewEvent,
  type ViewEvent,
} from "../../lib/checklist/page-state";
import { knownSpaceCodes } from "../../lib/checklist/readiness-view";
import { runDecision, runSubmit } from "../../lib/checklist/review-flow";
import type { DecisionResult } from "../../lib/checklist/review-model";

import {
  decideChecklist,
  getChecklist,
  saveChecklistGroup,
  submitChecklist,
  takeOverChecklist,
} from "../../services/checklists-api";
import type {
  ChecklistDecisionInput,
  ChecklistGroupPath,
  ChecklistSaveBody,
  ChecklistTakeoverInput,
  ChecklistView,
} from "../../types";
import { useSurveyCalls } from "../survey/survey-calls-context";
import type { ChecklistPageMessage, CommandOutcome } from "./checklist-context";

const NO_CODES: ReadonlyMap<string, string> = new Map();

export type ChecklistLoad = { state: "loading" } | { state: "ready"; view: ChecklistView } | { state: "error"; error: ChecklistUiError };

/**
 * State and commands of the checklist page (survey-checklist spec 6.2, 6.3): the read in the browser, per-panel and
 * all-panel locks, answers applied only when they are not older than the screen (W16-27), the drafts of other groups
 * rebased after a G1 removal or scope switch, and the page-level outcomes (404 drops the checklist's data and what was
 * typed for its lead and goes back to the lead list; 403 and read-only reload into read-only; a 403 of that read hides
 * the checklist and keeps the edits).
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
  const [notKept, setNotKept] = useState<Partial<Record<ChecklistGroupPath, DroppedEdit[]>>>({});
  /**
   * The codes of the spaces shown so far, for the edits of a space that was removed. They stay while the route is
   * hidden or its read is refused, as `notKept` and the drafts they name do, and show only beside those; a checklist
   * that is gone takes them.
   */
  const [spaceCodes, setSpaceCodes] = useState(NO_CODES);
  /** The view on screen, for merging answers that arrive later. */
  const viewRef = useRef<ChecklistView | null>(null);
  const newest = useRef(0);
  /**
   * Reads up to this number no longer say anything: this one, sent after them, has succeeded, or the page they were for
   * was left.
   */
  const settled = useRef(0);
  const live = useRef(false);
  /** Closed while Next keeps the route hidden: a late answer never puts the checklist back (W16-32). */
  const [gate] = useState(createAnswerGate);
  /** Set by a 403 until a successful read says what the viewer may do (spec 6.3). */
  const lockedRef = useRef(false);
  /** Set while the read of the page is refused; the message of a command does not outlive it (SV-158). */
  const refusedRef = useRef(false);
  /** Counts the 403 and 404 answers of checklist calls: the photos' object URLs are revoked on each (survey-media 6.2). */
  const [accessLost, setAccessLost] = useState(0);
  /** `read` itself, for a read that asks for another one (SV-004: newer in some versions, older in others). */
  const rereadRef = useRef<() => void>(() => undefined);

  /** Applies a view event (`viewEvent`): the read, a save or takeover answer, a 403. True when the page reads again. */
  const dispatchView = useCallback(
    (event: ViewEvent): boolean => {
      if (userId === null) return false;
      const next = viewEvent({ view: viewRef.current, locked: lockedRef.current }, event);
      // A 403 locks editing even while the route is hidden; nothing is shown until it is shown again.
      lockedRef.current = next.state.locked;
      if (!gate.open()) return false;
      const { view } = next.state;
      const changed = view !== viewRef.current;
      viewRef.current = view;
      if (view !== null && changed) {
        setLoaded({ userId, value: { state: "ready", view } });
        setSpaceCodes((known) => knownSpaceCodes(known, view));
      }
      return next.reload;
    },
    [userId, gate],
  );

  const leave = useCallback((gone: GoneScope) => {
    if (userId === null) return;
    newest.current += 1;
    settled.current = newest.current;
    // The checklist is gone for this user (W16-32): its data goes, nothing stays in the hidden route. So does what was
    // typed for the lead; after a 404 that may be about one photo only, no more than this checklist and the reason of
    // a requalification (survey-schedule spec 6.2, SV-158).
    for (const leadId of new Set([urlLeadId, viewRef.current?.leadId ?? urlLeadId])) {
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
    listFlash.set(userId, "leadNotFound");
    router.replace(LIST_PATH);
  }, [userId, urlLeadId, checklistId, router]);

  /**
   * Reads the checklist onto the screen; answers what the server said, also when a newer read takes the screen. A refusal
   * counts even while a newer read is on its way, which may never be answered: after a 403 the newer one can still show
   * the checklist, after a 404 the page has left and no read on its way counts.
   */
  const read = useCallback((): Promise<ChecklistView | null> => {
    if (userId === null) return Promise.resolve(null);
    const mine = ++newest.current;
    return getChecklist(checklistId).then((result) => {
      const answer = result.ok ? result.data : null;
      if (mine <= settled.current || !live.current) return answer;
      const error = toChecklistUiError(result);
      if (error === null) settled.current = mine;
      if (mine !== newest.current && error?.kind !== "forbidden" && error?.kind !== "not-found") return answer;
      if (error === null && result.ok) {
        // Also the message of a command that was still on its way when the read was refused.
        if (refusedRef.current) setMessage(null);
        refusedRef.current = false;
        if (dispatchView({ type: "read", view: result.data })) rereadRef.current();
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
  }, [userId, checklistId, dispatchView, leave]);

  useEffect(() => {
    rereadRef.current = () => void read();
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

  // Back after an outage the page stayed through (SV-191): the read says what the user may still see and do.
  useSessionReturn(() => void read());

  // Next keeps this route hidden (Activity) after navigating away and shows it again on Back: forget what it showed,
  // so a checklist the user can no longer see never shows again while the new read runs (W16-32), and the map of G1
  // mounts fresh (a Leaflet map cannot be shown again in its old container).
  useLayoutEffect(() => {
    gate.show();
    return () => {
      gate.hide();
      newest.current += 1;
      settled.current = newest.current;
      viewRef.current = null;
      setLoaded(null);
      setEarlier(null);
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

  /** After a G1 save that cascaded: the other groups' drafts rebased; an unresolved conflict stays (spec 6.2). */
  const rebaseOthers = useCallback(
    (answer: ChecklistView, screen: ChecklistView | null) => {
      if (userId === null) return;
      const keyOf = (group: ChecklistGroupPath) =>
        checklistDraftKey({ userId, leadId: answer.leadId ?? urlLeadId, checklistId, group });
      // The screens when the save was sent and now: a draft older than either is a conflict and keeps its version.
      const dropped = rebaseOtherDrafts(tabDrafts, keyOf, [screen, viewRef.current], answer);
      setNotKept((prev) => ({ ...prev, ...dropped }));
    },
    [userId, urlLeadId, checklistId],
  );

  /**
   * A refusal the page answers itself; true when it was one (the caller only reports failure). `gone`: what a 404 is
   * about, the lead or its checklist for every command of this page.
   */
  const handlePageFailure = useCallback(
    async (error: ChecklistUiError, gone: GoneScope = "lead"): Promise<boolean> => {
      if (error.kind === "forbidden" || error.kind === "not-found") setAccessLost((count) => count + 1);
      const step = pageFailureStep(error);
      if (step.kind === "leave") {
        leave(gone);
        return true;
      }
      if (step.kind === "reload") {
        // 403: no input stays editable while the page reads again, nor after a reload that fails (spec 6.3).
        if (error.kind === "forbidden") dispatchView({ type: "forbidden" });
        setMessage(step.message);
        await read();
        return true;
      }
      if (error.kind === "surveyor-ineligible") setMessage("surveyorIneligible");
      if (error.kind === "stale") await read();
      return step.kind === "session";
    },
    [leave, read, dispatchView],
  );

  const save = useCallback(
    async <G extends ChecklistGroupPath>(group: G, body: ChecklistSaveBody[G], cascade: boolean): Promise<CommandOutcome> => {
      setLocks((prev) => (cascade ? lockAll(prev) : lockGroup(prev, group)));
      // Read before the request: the route may be hidden (and its view forgotten) when the answer arrives.
      const screen = viewRef.current;
      try {
        const result = await saveChecklistGroup(checklistId, group, body);
        const error = toChecklistUiError(result);
        if (error === null && result.ok) {
          setMessage(null);
          if (cascade) rebaseOthers(result.data, screen);
          merge(result.data);
          return { kind: "saved" };
        }
        const failure = error ?? { kind: "retry" as const };
        await handlePageFailure(failure);
        return { kind: "failed", error: failure };
      } finally {
        setLocks((prev) => (cascade ? unlockAll(prev) : unlockGroup(prev, group)));
      }
    },
    [checklistId, merge, rebaseOthers, handlePageFailure],
  );

  const takeOver = useCallback(
    async (input: ChecklistTakeoverInput): Promise<CommandOutcome> => {
      setLocks(lockAll);
      try {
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
      } finally {
        setLocks(unlockAll);
      }
    },
    [checklistId, merge, read, handlePageFailure],
  );

  /**
   * Submits the revision on screen (survey-checklist submission 6.1). Drafts of a frozen revision can never be saved, so
   * they go with the submit.
   */
  const submit = useCallback(async (): Promise<CommandOutcome> => {
    setLocks(lockAll);
    try {
      return await runSubmit({
        send: () => submitChecklist(checklistId, { expectedVersion: viewRef.current?.version ?? 0 }),
        apply: (answer) => {
          setMessage(null);
          if (userId !== null) forgetChecklist(tabDrafts, { userId, leadId: answer.leadId ?? urlLeadId, checklistId });
          merge(answer);
        },
        read,
        pageFailure: handlePageFailure,
      });
    } finally {
      setLocks(unlockAll);
    }
  }, [checklistId, userId, urlLeadId, merge, read, handlePageFailure]);

  /** Sends a decision (survey-checklist submission 6.1); the sequence after a refusal is `runDecision`'s. */
  const decide = useCallback(
    async (input: ChecklistDecisionInput): Promise<DecisionResult> => {
      setLocks(lockAll);
      try {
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
      } finally {
        setLocks(unlockAll);
      }
    },
    [checklistId, merge, read, handlePageFailure],
  );

  const clearNotKept = useCallback((group: ChecklistGroupPath) => {
    setNotKept((prev) => {
      if (prev[group] === undefined) return prev;
      const next = { ...prev };
      delete next[group];
      return next;
    });
  }, []);

  const load: ChecklistLoad = loaded !== null && loaded.userId === userId ? loaded.value : { state: "loading" };
  return {
    userId,
    load,
    earlier,
    locks,
    message,
    spaceCodes,
    notKept,
    clearNotKept,
    save,
    takeOver,
    submit,
    decide,
    fail: handlePageFailure,
    reload: read,
    accessLost,
  };
}
