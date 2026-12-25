import { useCallback, useRef, useState } from "react";
import type { ApiResult } from "@/features/auth/client";
import type { LeadActivity } from "@/features/lead-shared";

import { detailFailureAction } from "../lib/detail-failure";
import { addEntry, countOf, fits, type HeldHistory, newestPage, olderPage } from "../lib/history-state";
import { type LeadUiError, toLeadUiError } from "../lib/lead-ui-error";
import { getLeadHistory, readHistoryPage } from "../services/owner-leads-api";
import type { LeadHistoryPage } from "../types";

/** The History of one lead for one user, while its page is on screen. */
export type LeadHistoryState = {
  userId: string;
  leadId: string;
  /** The entries read; null until the first page is there. */
  held: HeldHistory | null;
  /** The server has no paged read (sunvibe-server before #167): the lead's own `activities` are the whole History. */
  whole: boolean;
  /** Why the last read of the newest page brought nothing; entries read before stay. */
  failed: LeadUiError | null;
  /** The read of older entries. */
  older: "idle" | "loading" | LeadUiError;
};

/** The answer of a read: why it failed, or null when it was applied or is no longer wanted. */
type Read = Promise<LeadUiError | null>;

const isSession = (error: LeadUiError): boolean => detailFailureAction(error) === "session";

/** A 403 or a 404: the page no longer shows the lead. */
const isRefusal = (error: LeadUiError): boolean => ["forbidden", "leave-to-list"].includes(detailFailureAction(error));

/** GET on the path of the notes answers 405 where only the POST exists. */
const hasNoPages = (result: ApiResult<LeadHistoryPage>): boolean =>
  !result.ok && result.kind === "http" && result.status === 405;

/**
 * Reads a lead's History in pages (SV-055). Nothing is read ahead: every read writes an access-log row. `open` starts with
 * the newest page, `forget` drops everything and every answer still on its way (the page was hidden or left); nothing is
 * read between the two. What to do with a 403 or a 404 is the page's, so the reads give their failure back, also one that
 * arrives after `forget` and before the next `open`: the text typed for the lead goes with it (SV-158).
 */
export function useLeadHistory(userId: string | null, leadId: string) {
  const [shown, setShown] = useState<LeadHistoryState | null>(null);
  /** What `shown` is or will be: a command and a read that end together each build on the other. */
  const current = useRef<LeadHistoryState | null>(null);
  /** Number of the newest opening; the answers of an earlier one are dropped. */
  const opening = useRef(0);
  /** How often the page was opened. Not `opening`: that one also ends with `forget`. */
  const visits = useRef(0);
  /** Number of the newest read of the first page; an older answer is dropped, unless it is a refusal. */
  const newest = useRef(0);
  /**
   * Reads of the first page up to this number no longer say anything: this one, sent after them, has succeeded, or the
   * page was opened again since (as `settled` of the checklist page). An older page of the History is not counted here: a
   * refusal of it counts while the page is open, also after a later read has succeeded.
   */
  const settled = useRef(0);

  const put = useCallback((next: LeadHistoryState | null) => {
    current.current = next;
    setShown(next);
  }, []);

  const readNewest = useCallback(
    async (answer: Promise<ApiResult<LeadHistoryPage>>): Read => {
      const mine = ++newest.current;
      const result = await answer;
      const now = current.current;
      if (mine <= settled.current) return null;
      const error = result.ok || hasNoPages(result) ? null : (toLeadUiError(result) ?? { kind: "retry" as const });
      if (error === null) settled.current = mine;
      if (now === null) return error !== null && isRefusal(error) ? error : null;
      // A refusal counts even while a newer read is on its way, which may never be answered (SV-158).
      if (mine !== newest.current) return error !== null && isRefusal(error) ? error : null;
      if (error === null) {
        put(result.ok ? { ...now, held: newestPage(now.held, result.data), failed: null } : { ...now, whole: true, failed: null });
        return null;
      }
      if (!isSession(error)) put({ ...now, failed: error });
      return error;
    },
    [put],
  );

  const open = useCallback((): Read => {
    if (userId === null) return Promise.resolve(null);
    opening.current += 1;
    visits.current += 1;
    settled.current = newest.current;
    // Not shown yet: until the first answer the section loads anyway.
    current.current = { userId, leadId, held: null, whole: false, failed: null, older: "idle" };
    return readNewest(getLeadHistory(leadId, userId));
  }, [userId, leadId, readNewest]);

  const forget = useCallback(() => {
    opening.current += 1;
    newest.current += 1;
    put(null);
  }, [put]);

  /** The state of the lead these calls are for; null for the late command of a lead that is no longer on screen. */
  const mineNow = useCallback((): LeadHistoryState | null => {
    const now = current.current;
    return now !== null && now.userId === userId && now.leadId === leadId ? now : null;
  }, [userId, leadId]);

  /** The newest page again, after a command or a failure; its own request, so it holds what the command did. */
  const refresh = useCallback((): Read => {
    const now = mineNow();
    if (now === null || now.whole) return Promise.resolve(null);
    return readNewest(readHistoryPage(leadId));
  }, [leadId, mineNow, readNewest]);

  const loadOlder = useCallback(async (): Read => {
    const before = mineNow();
    const cursor = before?.held?.older ?? null;
    if (before === null || cursor === null || before.older === "loading") return null;
    const mine = opening.current;
    const visit = visits.current;
    put({ ...before, older: "loading" });
    const result = await readHistoryPage(leadId, cursor);
    const now = current.current;
    if (now === null) {
      const late = toLeadUiError(result);
      return visit === visits.current && late !== null && isRefusal(late) ? late : null;
    }
    if (mine !== opening.current || now.held === null) return null;
    if (result.ok) {
      const held = olderPage(now.held, cursor, result.data);
      put({ ...now, held, older: "idle" });
      // Someone added an entry since the newest page was read, or the pages do not fit together: read that page again.
      return result.data.totalElements > countOf(held) || !fits(held) ? refresh() : null;
    }
    const error = toLeadUiError(result) ?? { kind: "retry" };
    put({ ...now, older: isSession(error) ? "idle" : error });
    return error;
  }, [leadId, mineNow, put, refresh]);

  /** The entry a command answer brought. With no page to add it to, the page is read instead. */
  const add = useCallback(
    (entry: LeadActivity): Read => {
      const now = mineNow();
      if (now === null || now.whole) return Promise.resolve(null);
      if (now.held !== null) put({ ...now, held: addEntry(now.held, entry) });
      return now.held === null || now.failed !== null ? refresh() : Promise.resolve(null);
    },
    [mineNow, put, refresh],
  );

  const history = shown !== null && shown.userId === userId && shown.leadId === leadId ? shown : null;
  return { history, open, forget, refresh, loadOlder, add };
}
