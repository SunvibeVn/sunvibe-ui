import type { PublicListingList } from "../types";

// The home page list's page, its links and its states (listing-search E07-S13 spec E07S13-D2 as revised, E07S13-D4).

/** What the home list shows: nothing (switch off), a page of cards, the empty or past-end sentences, or the failure. */
export type HomeListingsState =
  | { kind: "off" }
  | { kind: "shown"; page: number; totalPages: number; list: PublicListingList }
  | { kind: "empty" }
  | { kind: "past-end"; count: number; countCapped: boolean }
  | { kind: "failed" };

/** The last page the list shows (BR-15). */
export const LAST_HOME_PAGE = 50;

/** A page written in decimal digits, leading zeros allowed: 1 to 99, checked against the last page after. */
const PAGE_VALUE = /^0*([1-9][0-9]?)$/;

/**
 * The page the block shows: the first value of `page`, in address order, that is a page from 1 to 50 written in
 * decimal digits (leading zeros read); with none, page 1, and never a redirect (E07S13-D2).
 */
export function parseHomePage(value: string | string[] | undefined): number {
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  for (const candidate of values) {
    const digits = PAGE_VALUE.exec(candidate)?.[1];
    if (digits === undefined) continue;
    const page = Number(digits);
    if (page <= LAST_HOME_PAGE) return page;
  }
  return 1;
}

/** The address of a page of the list: only `page`, written without zeros, and the block's fragment. */
export function homePageHref(page: number): string {
  return page <= 1 ? "/#home-listings" : `/?page=${page}#home-listings`;
}

/**
 * The address "Thử lại" opens: `/` and the request's query as it came (every key and value, repeated keys kept, each
 * encoded by URLSearchParams), never a fragment, so the whole page is opened again from its top (E07S13-D4).
 */
export function homeRetryHref(searchParams: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  const text = query.toString();
  return text ? `/?${text}` : "/";
}
