import { describe, expect, it } from "vitest";
import type { LeadActivity } from "@/features/lead-shared";

import type { LeadHistoryPage } from "../types";
import { addEntry, countOf, entriesOf, firstNoOf, fits, type HeldHistory, newestPage, olderPage } from "./history-state";

const PAGE = 50;

/** Entry `no` of the lead; its cursor is its number. */
const entry = (no: number, more: Partial<LeadActivity> = {}): LeadActivity => ({
  type: "NOTE_ADDED",
  note: `note ${no}`,
  actorUserId: "U1",
  occurredAt: new Date(Date.UTC(2026, 11, 1, 0, no)).toISOString(),
  ...more,
});
const run = (from: number, to: number): LeadActivity[] => Array.from({ length: to - from + 1 }, (_, index) => entry(from + index));

/** The page the API answers for a lead with `history` (oldest first): the newest entries older than `cursor`. */
function pageOf(history: readonly LeadActivity[], cursor?: string): LeadHistoryPage {
  const end = cursor === undefined ? history.length : Number(cursor) - 1;
  const start = Math.max(0, end - PAGE);
  return {
    items: history.slice(start, end).reverse(),
    totalElements: history.length,
    hasMore: start > 0,
    nextCursor: start > 0 ? String(start + 1) : null,
  };
}
const older = (held: HeldHistory, history: readonly LeadActivity[]): HeldHistory =>
  olderPage(held, held.older as string, pageOf(history, held.older as string));

describe("a lead's History read in pages (SV-055)", () => {
  it("numbers the newest page from the total and shows it oldest first", () => {
    const held = newestPage(null, pageOf(run(1, 120)));
    expect(held.firstNo).toBe(71);
    expect(entriesOf(held)).toEqual(run(71, 120));
    expect(countOf(held)).toBe(120);
    expect(held.older).toBe("71");
  });

  it("reads 120 entries in three pages, none twice and none missing", () => {
    const history = run(1, 120);
    const second = older(newestPage(null, pageOf(history)), history);
    expect(second.firstNo).toBe(21);
    expect(entriesOf(second)).toEqual(run(21, 120));
    const third = older(second, history);
    expect(third).toMatchObject({ firstNo: 1, older: null });
    expect(entriesOf(third)).toEqual(history);
  });

  it("keeps the numbers of the rows when an entry arrives between two pages, and knows it does not hold it", () => {
    const held = newestPage(null, pageOf(run(1, 120)));
    const page = pageOf(run(1, 121), held.older as string);
    const next = olderPage(held, held.older as string, page);
    expect(next.firstNo).toBe(21);
    expect(entriesOf(next)).toEqual(run(21, 120));
    expect(countOf(next)).toBe(120);
    expect(page.totalElements).toBe(121);
  });

  it("puts a newer first page onto the older entries already held", () => {
    const held = older(newestPage(null, pageOf(run(1, 120))), run(1, 120));
    const next = newestPage(held, pageOf(run(1, 123)));
    expect(next.firstNo).toBe(21);
    expect(entriesOf(next)).toEqual(run(21, 123));
    expect(next.older).toBe(held.older);
  });

  it("puts a page that starts right after the held entries onto them", () => {
    const held = newestPage(null, pageOf(run(1, 60)));
    const next = newestPage(held, pageOf(run(1, 110)));
    expect(next.firstNo).toBe(11);
    expect(entriesOf(next)).toEqual(run(11, 110));
  });

  it("starts again from the newest page when more entries arrived than a page holds: no gap is ever shown", () => {
    const held = newestPage(null, pageOf(run(1, 60)));
    const next = newestPage(held, pageOf(run(1, 111)));
    expect(next).toEqual(newestPage(null, pageOf(run(1, 111))));
  });

  it("starts again from the newest page when an entry was put between the held ones (saved late)", () => {
    const history = run(1, 60);
    const held = older(newestPage(null, pageOf(history)), history);
    const late = [...run(1, 5), entry(5, { note: "saved late" }), ...run(6, 60)];
    expect(newestPage(held, pageOf(late))).toEqual(newestPage(null, pageOf(late)));
  });

  it("drops an older page that no longer continues the held entries", () => {
    const held = newestPage(null, pageOf(run(1, 120)));
    expect(olderPage(held, "20", pageOf(run(1, 120), "20"))).toBe(held);
  });

  it("sees that an older page does not fit, and starts again from the newest page", () => {
    const history = run(1, 120);
    const held = older(newestPage(null, pageOf(history)), history);
    expect(fits(held)).toBe(true);
    expect(fits(older(held, history))).toBe(true);
    // An entry saved late made the oldest page longer than its numbers allow.
    const late = olderPage(held, held.older as string, { items: run(1, 21).reverse(), totalElements: 121, hasMore: false, nextCursor: null });
    expect(fits(late)).toBe(false);
    // Never fewer than it shows: "the newest 121 of 120" would be wrong until that page is there.
    expect(countOf(late)).toBe(121);
    // The rows are numbered as they are counted: 1 to 121, never from 0.
    expect(firstNoOf(late)).toBe(1);
    expect(firstNoOf(held)).toBe(21);
    // The API answers an empty page for a cursor it does not know.
    const unknown = olderPage(held, held.older as string, { items: [], totalElements: 120, hasMore: false, nextCursor: null });
    expect(fits(unknown)).toBe(false);
    for (const broken of [late, unknown]) expect(newestPage(broken, pageOf(history))).toEqual(newestPage(null, pageOf(history)));
  });

  it("holds an empty History", () => {
    const held = newestPage(null, pageOf([]));
    expect(held).toMatchObject({ firstNo: 1, older: null });
    expect(entriesOf(held)).toEqual([]);
  });
});

describe("the entries of command answers", () => {
  const answered = entry(61, { type: "SURVEY_BOOKED", note: undefined, referenceId: "A1", referenceNo: 1 });
  /** The same entry as a read gives it: absent values are null. */
  const asRead: LeadActivity = { ...answered, note: null, nextActionAt: null } as unknown as LeadActivity;

  it("adds the entry of an answer as the last row, once", () => {
    const held = addEntry(newestPage(null, pageOf(run(1, 60))), answered);
    expect(entriesOf(held).at(-1)).toEqual(answered);
    expect(countOf(held)).toBe(61);
    expect(addEntry(held, { ...answered })).toBe(held);
  });

  it("does not add an entry that a read already brought (a replayed note)", () => {
    const held = newestPage(null, pageOf(run(1, 60)));
    expect(addEntry(held, { ...entry(58) })).toBe(held);
  });

  it("takes the entry from the read once a page holds it", () => {
    const held = addEntry(newestPage(null, pageOf(run(1, 60))), answered);
    const next = newestPage(held, pageOf([...run(1, 60), asRead, entry(62)]));
    expect(entriesOf(next).slice(-3)).toEqual([entry(60), asRead, entry(62)]);
    expect(countOf(next)).toBe(62);
  });

  it("does not show the entry twice when an older page brings it (a note replayed after many others)", () => {
    const history = run(1, 111);
    const held = addEntry(newestPage(null, pageOf(history)), entry(60));
    const next = older(held, history);
    expect(entriesOf(next)).toEqual(run(12, 111));
    expect(countOf(next)).toBe(111);
  });

  it("keeps the entry while a page read before it arrives late", () => {
    const held = addEntry(newestPage(null, pageOf(run(1, 60))), answered);
    const next = newestPage(held, pageOf(run(1, 60)));
    expect(entriesOf(next).at(-1)).toEqual(answered);
    expect(countOf(next)).toBe(61);
  });

  it("tells two entries of one moment apart by their type, person and reference", () => {
    const held = newestPage(null, pageOf([...run(1, 3), answered]));
    for (const other of [{ type: "SURVEY_CONFIRMED" as const }, { referenceId: "A2" }, { actorUserId: "U2" }]) {
      expect(countOf(addEntry(held, { ...answered, ...other }))).toBe(5);
    }
  });
});
