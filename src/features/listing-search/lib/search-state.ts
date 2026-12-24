import type { PublicListingQuery } from "../types";

// The address of the long-term rental search page (listing-search E07-S8 spec 3.2; E07S8-D2; E07-S9 spec 3.6, E07S9-D6):
// what is read from it, the canonical address every link and form builds, and the list query of the applied values.

/** The search page of long-term rentals (BR-1). */
export const SEARCH_PATH = "/rentals/long-term";

/** The last page shown: 1,000 listings, 20 a page (BR-5). */
export const LAST_SEARCH_PAGE = 50;

/** The most wards one search applies (BR-6, E-13). */
export const MAX_WARDS = 10;

/** A catalog code of a province or a ward, as the list API reads it (spec 4.1). */
export const CODE_VALUE = /^[0-9A-Za-z]{1,10}$/;

/** A page written in decimal digits, leading zeros allowed: 1 to 99, checked against the last page after. */
const PAGE_VALUE = /^0*([1-9][0-9]?)$/;

/** A rent of the address in decimal digits, leading zeros read: 0 to 999,999,999,999,999 (spec 3.6, E07S9-D1). */
const RENT_VALUE = /^0*([0-9]{1,15})$/;

/** The three orders of BR-4: the default, then the rent ascending or descending. */
export type SearchOrder = "latest" | "rent-asc" | "rent-desc";

/** The two orders the address writes; the default order is written by no `sort`. */
const ADDRESS_ORDERS: readonly SearchOrder[] = ["rent-asc", "rent-desc"];

/** The list API's name of each order (spec 4.1); the default order is sent as no `sort`. */
const API_ORDERS = { "rent-asc": "RENT_ASC", "rent-desc": "RENT_DESC" } as const;

/**
 * What an address holds before the catalog is read: the province and ward values in their pattern, in address order
 * (repeats kept), the first valid value of each rent (an inverted pair as it stands: the page decides it), the first
 * order of the two the address writes, and the first page from 1 to 50 with whether a `page` was given at all (a page
 * given with no valid value is a malformed page, E07S8-D4).
 */
export type RawSearchQuery = {
  provinces: string[];
  wards: string[];
  rentFrom: number | null;
  rentTo: number | null;
  order: SearchOrder;
  page: number | null;
  pageGiven: boolean;
};

/** The two rents of a search, each null when not applied; 0 is a value. */
type Rents = { rentFrom: number | null; rentTo: number | null };

/**
 * The request's query as one text: every key and value, repeated keys in their order, each encoded by URLSearchParams
 * (as `homeRetryHref` builds it), so one opening has one cache key and `parseSearchQuery` reads the same values.
 */
export function queryTextOf(searchParams: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  return query.toString();
}

/** The first page from 1 to 50 among the values, in address order; null with none. */
function firstPage(values: string[]): number | null {
  for (const candidate of values) {
    const digits = PAGE_VALUE.exec(candidate)?.[1];
    if (digits === undefined) continue;
    const page = Number(digits);
    if (page <= LAST_SEARCH_PAGE) return page;
  }
  return null;
}

/**
 * The first rent among the values, in address order: decimal digits, 0 to 999,999,999,999,999, leading zeros read; a
 * sign, a dot, a letter, more digits or an empty value is skipped for the next (spec 3.6, BR-6). Null with none.
 */
export function firstRent(values: readonly string[]): number | null {
  for (const candidate of values) {
    const digits = RENT_VALUE.exec(candidate)?.[1];
    if (digits !== undefined) return Number(digits);
  }
  return null;
}

/** Whether a rent end is applied; a rent of 0 is (spec 3.6, 3.7 point 6). */
export function rentApplied(rents: Rents): boolean {
  return rents.rentFrom !== null || rents.rentTo !== null;
}

/**
 * The values of a search address (spec 3.2): a value outside its pattern and any other parameter is left out here;
 * which codes the catalog holds, and whether the two rents are a range, is decided by the page (search-page-flow.ts).
 */
export function parseSearchQuery(queryText: string): RawSearchQuery {
  const query = new URLSearchParams(queryText);
  const pages = query.getAll("page");
  return {
    provinces: query.getAll("province").filter((value) => CODE_VALUE.test(value)),
    wards: query.getAll("ward").filter((value) => CODE_VALUE.test(value)),
    rentFrom: firstRent(query.getAll("rent-from")),
    rentTo: firstRent(query.getAll("rent-to")),
    order: query.getAll("sort").find((value): value is SearchOrder => ADDRESS_ORDERS.includes(value as SearchOrder)) ?? "latest",
    page: firstPage(pages),
    pageGiven: pages.length > 0,
  };
}

/** Codes in ascending order, each once. */
function ascendingOnce(codes: readonly string[]): string[] {
  return [...new Set(codes)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The canonical address of a search (spec 3.2, BR-6; E07-S9 spec 3.6): the path, then `province`, each `ward` once in
 * ascending code order, `rent-from` and `rent-to` when given (0 included), `sort` when not the default order, `page` when
 * not 1, and nothing else.
 */
export function searchHref(place: {
  province?: string | null;
  wards?: readonly string[];
  rentFrom?: number | null;
  rentTo?: number | null;
  order?: SearchOrder;
  page?: number;
}): string {
  const query = new URLSearchParams();
  if (place.province) query.append("province", place.province);
  for (const ward of ascendingOnce(place.wards ?? [])) query.append("ward", ward);
  if (place.rentFrom !== undefined && place.rentFrom !== null) query.append("rent-from", String(place.rentFrom));
  if (place.rentTo !== undefined && place.rentTo !== null) query.append("rent-to", String(place.rentTo));
  if (place.order && place.order !== "latest") query.append("sort", place.order);
  if (place.page !== undefined && place.page > 1) query.append("page", String(place.page));
  const text = query.toString();
  return text ? `${SEARCH_PATH}?${text}` : SEARCH_PATH;
}

/**
 * The values a search page applies, by code: what the list read and the canonical address are built from. The rents
 * are required parts, so every address built from the applied search keeps them.
 */
type AppliedCodes = Rents & {
  province: { code: string } | null;
  wards: ReadonlyArray<{ code: string }>;
  order: SearchOrder;
  page: number;
};

/** The canonical address of the applied values, at the given page (page 1 by default). */
export function appliedHref(applied: AppliedCodes, change: { page?: number; order?: SearchOrder } = {}): string {
  return searchHref({
    province: applied.province?.code ?? null,
    wards: applied.wards.map((ward) => ward.code),
    rentFrom: applied.rentFrom,
    rentTo: applied.rentTo,
    order: change.order ?? applied.order,
    page: change.page ?? 1,
  });
}

/**
 * The list query of the applied values (spec 3.3 step 5, 4.1): `page` always; `province` and `ward` (ascending) only
 * when applied; `rentFrom` and `rentTo` only when applied (0 included); `sort` only for the two rent orders, so the
 * unfiltered page n sends what the home read sends (S8-AC-39).
 */
export function toListQuery(applied: AppliedCodes): PublicListingQuery {
  const query: PublicListingQuery = { page: applied.page };
  if (applied.province) query.province = applied.province.code;
  if (applied.wards.length > 0) query.ward = ascendingOnce(applied.wards.map((ward) => ward.code));
  if (applied.rentFrom !== null) query.rentFrom = applied.rentFrom;
  if (applied.rentTo !== null) query.rentTo = applied.rentTo;
  if (applied.order !== "latest") query.sort = API_ORDERS[applied.order];
  return query;
}
