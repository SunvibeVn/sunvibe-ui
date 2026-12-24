import type { PublicListingList } from "../types";

// The home page list's states and its retry link (listing-search E07-S13 spec E07S13-D4). Its page and addresses are
// read and built with the filters in home-search-state.ts (listing-search E07-S9 spec 6.1).

/** What the home list shows: nothing (switch off), a page of cards, the empty or past-end sentences, or the failure. */
export type HomeListingsState =
  | { kind: "off" }
  | { kind: "shown"; page: number; totalPages: number; list: PublicListingList }
  | { kind: "empty" }
  | { kind: "past-end"; count: number; countCapped: boolean }
  | { kind: "failed" };

/** The last page the list shows (BR-15). */
export const LAST_HOME_PAGE = 50;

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
