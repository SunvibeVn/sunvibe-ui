import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ApiResult } from "@/features/auth/client";

import { isRefusal, isSession } from "../lib/detail-failure";
import type { NewestIntentChanges } from "../lib/intent-changes-model";
import { type LeadUiError, toLeadUiError } from "../lib/lead-ui-error";
import { readIntentChangePage } from "../services/owner-leads-api";
import type { LeadIntentChangePage } from "../types";

type Pages = {
  userId: string;
  leadId: string;
  /** How many changes the lead had when these pages were asked for; null before the first is. */
  total: number | null;
  /** Newest first. */
  changes: LeadIntentChangePage["items"];
  /** The next page is the one before this cycle; null when there is nothing older. */
  beforeCycle: number | null;
  older: "idle" | "loading" | LeadUiError;
};

/**
 * Reads the requirement changes of a lead that are older than those that came with it (acquisition-owner-lead-queue IC-10
 * to IC-13), a page at a time and only when asked: every read writes an access-log row. The pages belong to one `total` of
 * the lead: once it brings another, they are closed, and rows still on their way are dropped. As with `useLeadHistory`,
 * `open` and `forget` frame the time the page shows, and what to do with a 403 or a 404 is the page's: a refusal is given
 * back until the next `open`, also after `forget` or another total.
 */
export function useOlderIntentChanges(userId: string | null, leadId: string, detail: NewestIntentChanges | null) {
  const [shown, setShown] = useState<Pages | null>(null);
  /** What `shown` is or will be. */
  const current = useRef<Pages | null>(null);
  /** The changes that came with the lead, as last shown: an answer is measured against these. */
  const newest = useRef(detail);
  /** How often the page was opened; an answer to an earlier opening says nothing. */
  const visits = useRef(0);

  useLayoutEffect(() => {
    newest.current = detail;
    // Next hides the route: nothing of the lead stays behind in it.
    return () => {
      newest.current = null;
    };
  }, [detail]);

  const put = useCallback((next: Pages | null) => {
    current.current = next;
    setShown(next);
  }, []);

  const open = useCallback(() => {
    visits.current += 1;
    put(userId === null ? null : { userId, leadId, total: null, changes: [], beforeCycle: null, older: "idle" });
  }, [userId, leadId, put]);

  const forget = useCallback(() => put(null), [put]);

  /** Applies the answer of a read sent in `visit` for a lead with `total` changes; gives back why it failed, if that counts. */
  const end = useCallback(
    (result: ApiResult<LeadIntentChangePage>, visit: number, total: number): LeadUiError | null => {
      if (visit !== visits.current) return null;
      const now = current.current;
      const error = result.ok ? null : (toLeadUiError(result) ?? { kind: "retry" as const });
      const wanted = now !== null && now.total === total;
      if (!wanted || newest.current?.total !== total) {
        // The lead may show this total again: then the page can be asked for again.
        if (wanted) put({ ...now, older: "idle" });
        return error !== null && isRefusal(error) ? error : null;
      }
      if (result.ok) {
        const { items, hasMore } = result.data;
        const beforeCycle = hasMore ? (items.at(-1)?.newIntentCycle ?? null) : null;
        put({ ...now, changes: [...now.changes, ...items], beforeCycle, older: "idle" });
        return null;
      }
      put({ ...now, older: error === null || isSession(error) ? "idle" : error });
      return error;
    },
    [put],
  );

  /** Why the read failed, or null when it was applied, is no longer wanted, or nothing was to be read. */
  const loadOlder = useCallback((): Promise<LeadUiError | null> => {
    const now = current.current;
    const lead = newest.current;
    if (now === null || now.userId !== userId || now.leadId !== leadId || lead === null) return Promise.resolve(null);
    const pages: Pages =
      now.total === lead.total ? now : { userId, leadId, total: lead.total, changes: [], beforeCycle: lead.lowestCycle, older: "idle" };
    if (pages.beforeCycle === null || pages.older === "loading") return Promise.resolve(null);
    const visit = visits.current;
    const { total } = lead;
    put({ ...pages, older: "loading" });
    return readIntentChangePage(leadId, pages.beforeCycle).then((result) => end(result, visit, total));
  }, [userId, leadId, put, end]);

  const mine = shown !== null && shown.userId === userId && shown.leadId === leadId && shown.total !== null && shown.total === detail?.total;
  /** The older pages; null until the first is asked for. */
  const held = mine ? { changes: shown.changes, hasMore: shown.beforeCycle !== null, older: shown.older } : null;
  return { held, open, forget, loadOlder };
}
