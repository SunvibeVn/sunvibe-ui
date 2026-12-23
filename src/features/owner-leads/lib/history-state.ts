import type { LeadActivity } from "@/features/lead-shared";

import type { LeadHistoryPage } from "../types";

/**
 * The part of a lead's History the page holds (SV-055): the newest entries without a gap, down to the oldest one read.
 * The API gives them newest first, 50 at a time; the page shows them oldest first with their number in the whole History.
 */
export type HeldHistory = {
  /** The entries read, oldest first. */
  read: readonly LeadActivity[];
  /** The entries that command answers brought and no read has yet; they come after `read`. */
  added: readonly LeadActivity[];
  /** The number of the oldest entry held; 1 is the first entry of the lead. */
  firstNo: number;
  /** The cursor of the page before; null when the first entry of the lead is held. */
  older: string | null;
};

/** The entries held, oldest first. */
export const entriesOf = (held: HeldHistory): LeadActivity[] => [...held.read, ...held.added];

/** The number the oldest row held shows: never below 1, also when an entry saved late made the pages longer than counted. */
export const firstNoOf = (held: HeldHistory): number => Math.max(held.firstNo, 1);

/** How many entries the lead has, as far as the page knows: the number of the newest one held, and never fewer than held. */
export const countOf = (held: HeldHistory): number => firstNoOf(held) - 1 + held.read.length + held.added.length;

/**
 * False when the entries held do not end where their numbers say: the first entry of the lead is number 1. An entry saved
 * late among the older ones, or a cursor the API no longer knows, does that; the next newest page starts again.
 */
export const fits = (held: HeldHistory): boolean => (held.older === null) === (held.firstNo === 1);

/**
 * True for one entry in two answers. Entries have no id; a command answer leaves out what a read gives as null, and a
 * person adds no two entries of a kind in one microsecond.
 */
const sameEntry = (a: LeadActivity, b: LeadActivity): boolean =>
  a.type === b.type &&
  a.occurredAt === b.occurredAt &&
  (a.actorUserId ?? null) === (b.actorUserId ?? null) &&
  (a.referenceId ?? null) === (b.referenceId ?? null);

/**
 * The History after a read of the newest page. The older entries held before stay when the page continues them; when it
 * does not (more new entries than a page holds, or one put between the held ones) the page starts again from the newest
 * entries, so no gap is ever shown as a full History. The entry of a command answer the page does not hold stays.
 */
export function newestPage(held: HeldHistory | null, page: LeadHistoryPage): HeldHistory {
  const read = [...page.items].reverse();
  const firstNo = page.totalElements - read.length + 1;
  if (held === null) return { read, added: [], firstNo, older: page.nextCursor };

  const added = held.added.filter((row) => !read.some((entry) => sameEntry(entry, row)));
  const before = firstNo - held.firstNo;
  const continues =
    fits(held) &&
    before > 0 && (before === held.read.length || (before < held.read.length && sameEntry(held.read[before], read[0])));
  return continues
    ? { read: [...held.read.slice(0, before), ...read], added, firstNo: held.firstNo, older: held.older }
    : { read, added, firstNo, older: page.nextCursor };
}

/** The History after the read of the page before; the same one when `cursor` is no longer where it ends. */
export function olderPage(held: HeldHistory, cursor: string, page: LeadHistoryPage): HeldHistory {
  if (held.older !== cursor) return held;
  return {
    ...held,
    read: [...[...page.items].reverse(), ...held.read],
    // The answer of a note sent again can bring an entry from far back: it now stands in its place.
    added: held.added.filter((row) => !page.items.some((entry) => sameEntry(entry, row))),
    firstNo: held.firstNo - page.items.length,
    older: page.nextCursor,
  };
}

/** The History with the entry of a command answer as its last row; the same one when it is held already. */
export function addEntry(held: HeldHistory, entry: LeadActivity): HeldHistory {
  if (entriesOf(held).some((row) => sameEntry(row, entry))) return held;
  return { ...held, added: [...held.added, entry] };
}
