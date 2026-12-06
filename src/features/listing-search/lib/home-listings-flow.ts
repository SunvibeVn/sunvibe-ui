import { paginationRange } from "@/components/ui/pagination-range";

import type { PublicListingsResult } from "../types";

import { type HomeListingsState, LAST_HOME_PAGE } from "./home-listings-state";

/** The cards of one page of the API (E07S13-D7). */
const PAGE_SIZE = 20;

/**
 * The state of the home list for one opening (listing-search E07-S13 spec E07S13-D4, D7): with the switch off, nothing
 * and no read; else one read of the given page. A failed read, or one that throws, is the failure, never the empty
 * sentence; a count of 0 is empty on any page; no card past page 1 is past the end; total pages are
 * min(50, ceil(count / 20)). It never throws.
 */
export async function decideHomeListings(input: {
  enabled: boolean;
  page: number;
  read: (page: number) => Promise<PublicListingsResult>;
}): Promise<HomeListingsState> {
  if (!input.enabled) return { kind: "off" };
  let result: PublicListingsResult;
  try {
    result = await input.read(input.page);
  } catch {
    return { kind: "failed" };
  }
  if (result.kind !== "ok") return { kind: "failed" };
  const { list } = result;
  if (list.count === 0) return { kind: "empty" };
  if (list.cards.length === 0) {
    // Page 1 always holds cards when the count is not 0; an answer that says otherwise is no answer to show.
    return input.page > 1 ? { kind: "past-end", count: list.count, countCapped: list.countCapped } : { kind: "failed" };
  }
  const { totalPages } = paginationRange(input.page, PAGE_SIZE, list.count);
  return { kind: "shown", page: input.page, totalPages: Math.min(LAST_HOME_PAGE, totalPages), list };
}
