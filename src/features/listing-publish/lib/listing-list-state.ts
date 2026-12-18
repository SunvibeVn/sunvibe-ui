import type { ListingListItem, ListingListQuery } from "../types";

type ListingStateCode = ListingListItem["state"];
type ListingReasonCode = ListingListItem["reasons"][number];

/** `Record` over the generated union: a state without an entry fails typecheck. */
const STATE_CODES: Record<ListingStateCode, true> = {
  UNPUBLISHED: true,
  PUBLISHED: true,
  PAUSED: true,
  URGENTLY_UNPUBLISHED: true,
  ARCHIVED: true,
};

/** `Record` over the generated union: a reason without an entry fails typecheck. */
const REASON_CODES: Record<ListingReasonCode, true> = {
  LISTING_STATE: true,
  ADVERTISING_RIGHT: true,
  TERMS_NOT_IN_EFFECT: true,
  UNIT_NOT_AVAILABLE: true,
  FRESHNESS: true,
};

/** The five states, in the contract's order: the options of the "State" filter (spec section 6). */
export const LISTING_STATES = Object.keys(STATE_CODES) as ListingStateCode[];
/** The five reasons, in the contract's order: the options of the "Reason" filter (spec section 6). */
export const LISTING_REASONS = Object.keys(REASON_CODES) as ListingReasonCode[];

/**
 * The seven filters of the listing list as the address holds them (spec section 6, E06S16a-D5, D11), under the names of
 * the API's query; a filter that is not set is absent. The cursor is never part of it: it is the view's state.
 */
export type ListingListFilters = {
  state?: ListingStateCode;
  visible?: boolean;
  reason?: ListingReasonCode;
  reconfirmationDue?: boolean;
  takedownMarked?: boolean;
  agreementEndFrom?: string;
  agreementEndTo?: string;
};

/** A change of some filters: a value sets one, `null` clears it, an absent key keeps it. */
export type ListingFilterChange = { [K in keyof ListingListFilters]?: ListingListFilters[K] | null };

/** The filters in the order the address and the query write them. */
const FILTER_NAMES = [
  "state",
  "visible",
  "reason",
  "reconfirmationDue",
  "takedownMarked",
  "agreementEndFrom",
  "agreementEndTo",
] as const satisfies readonly (keyof ListingListFilters)[];

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a `YYYY-MM-DD` that names a real day (`2026-02-30` does not), the only form the API binds. */
function isDay(value: string): boolean {
  const parts = DAY.exec(value);
  if (parts === null) return false;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** `true` and `false` only, the two spellings the page writes; anything else is not set. */
function booleanOf(value: string | null): boolean | undefined {
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

/**
 * Reads the filters from the address. A value the page does not know (another spelling, an unknown code, a date that is
 * not a real `YYYY-MM-DD` day) is dropped, never sent (E06S16a-D11); other parameters are ignored.
 */
export function parseListingListFilters(params: URLSearchParams): ListingListFilters {
  const filters: ListingListFilters = {};
  const state = params.get("state");
  if (state !== null && Object.hasOwn(STATE_CODES, state)) filters.state = state as ListingStateCode;
  const visible = booleanOf(params.get("visible"));
  if (visible !== undefined) filters.visible = visible;
  const reason = params.get("reason");
  if (reason !== null && Object.hasOwn(REASON_CODES, reason)) filters.reason = reason as ListingReasonCode;
  const reconfirmationDue = booleanOf(params.get("reconfirmationDue"));
  if (reconfirmationDue !== undefined) filters.reconfirmationDue = reconfirmationDue;
  const takedownMarked = booleanOf(params.get("takedownMarked"));
  if (takedownMarked !== undefined) filters.takedownMarked = takedownMarked;
  const from = params.get("agreementEndFrom");
  if (from !== null && isDay(from)) filters.agreementEndFrom = from;
  const to = params.get("agreementEndTo");
  if (to !== null && isDay(to)) filters.agreementEndTo = to;
  return filters;
}

/** The query string (without `?`) of the set filters, in a fixed order; empty when none is set. */
export function serializeListingListFilters(filters: ListingListFilters): string {
  const params = new URLSearchParams();
  for (const name of FILTER_NAMES) {
    const value = filters[name];
    if (value !== undefined) params.set(name, String(value));
  }
  return params.toString();
}

/** True when at least one filter is set ("No listing matches." rather than "No listing yet."). */
export function hasListingFilter(filters: ListingListFilters): boolean {
  return FILTER_NAMES.some((name) => filters[name] !== undefined);
}

/** The filters after one change: the changed ones set or cleared, every other kept. */
export function withListingFilter(filters: ListingListFilters, change: ListingFilterChange): ListingListFilters {
  const next: Record<string, unknown> = {};
  for (const name of FILTER_NAMES) {
    const value = Object.hasOwn(change, name) && change[name] !== undefined ? change[name] : filters[name];
    if (value !== undefined && value !== null) next[name] = value;
  }
  return next as ListingListFilters;
}

/** The API query of the filters: only the set ones, and the cursor of "Load more" when there is one. */
export function toListingListQuery(filters: ListingListFilters, cursorOrNull: string | null): ListingListQuery {
  const query: Record<string, unknown> = {};
  for (const name of FILTER_NAMES) {
    if (filters[name] !== undefined) query[name] = filters[name];
  }
  if (cursorOrNull !== null) query.cursor = cursorOrNull;
  return query as ListingListQuery;
}
