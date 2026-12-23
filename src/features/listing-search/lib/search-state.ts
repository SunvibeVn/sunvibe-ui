import type { PublicListingQuery } from "../types";

// The address of the long-term rental search page (listing-search E07-S8 spec 3.2; E07S8-D2): what is read from it,
// the canonical address every link and form builds, and the list query of the applied values.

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

/** The three orders of BR-4: the default, then the rent ascending or descending. */
export type SearchOrder = "latest" | "rent-asc" | "rent-desc";

/** The two orders the address writes; the default order is written by no `sort`. */
const ADDRESS_ORDERS: readonly SearchOrder[] = ["rent-asc", "rent-desc"];

/** The list API's name of each order (spec 4.1); the default order is sent as no `sort`. */
const API_ORDERS = { "rent-asc": "RENT_ASC", "rent-desc": "RENT_DESC" } as const;

/**
 * What an address holds before the catalog is read: the province and ward values in their pattern, in address order
 * (repeats kept), the first order of the two the address writes, and the first page from 1 to 50 with whether a
 * `page` was given at all (a page given with no valid value is a malformed page, E07S8-D4).
 */
export type RawSearchQuery = {
  provinces: string[];
  wards: string[];
  order: SearchOrder;
  page: number | null;
  pageGiven: boolean;
};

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
 * The values of a search address (spec 3.2): a value outside its pattern and any other parameter is left out here;
 * which codes the catalog holds is decided by the page (search-page-flow.ts).
 */
export function parseSearchQuery(queryText: string): RawSearchQuery {
  const query = new URLSearchParams(queryText);
  const pages = query.getAll("page");
  return {
    provinces: query.getAll("province").filter((value) => CODE_VALUE.test(value)),
    wards: query.getAll("ward").filter((value) => CODE_VALUE.test(value)),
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
 * The canonical address of a search (spec 3.2, BR-6): the path, then `province`, each `ward` once in ascending code
 * order, `sort` when not the default order, `page` when not 1, and nothing else.
 */
export function searchHref(place: {
  province?: string | null;
  wards?: readonly string[];
  order?: SearchOrder;
  page?: number;
}): string {
  const query = new URLSearchParams();
  if (place.province) query.append("province", place.province);
  for (const ward of ascendingOnce(place.wards ?? [])) query.append("ward", ward);
  if (place.order && place.order !== "latest") query.append("sort", place.order);
  if (place.page !== undefined && place.page > 1) query.append("page", String(place.page));
  const text = query.toString();
  return text ? `${SEARCH_PATH}?${text}` : SEARCH_PATH;
}

/** The values a search page applies, by code: what the list read and the canonical address are built from. */
type AppliedCodes = {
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
    order: change.order ?? applied.order,
    page: change.page ?? 1,
  });
}

/**
 * The list query of the applied values (spec 3.3 step 5, 4.1): `page` always; `province` and `ward` (ascending) only
 * when applied; `sort` only for the two rent orders, so the unfiltered page n sends what the home read sends (S8-AC-39).
 */
export function toListQuery(applied: AppliedCodes): PublicListingQuery {
  const query: PublicListingQuery = { page: applied.page };
  if (applied.province) query.province = applied.province.code;
  if (applied.wards.length > 0) query.ward = ascendingOnce(applied.wards.map((ward) => ward.code));
  if (applied.order !== "latest") query.sort = API_ORDERS[applied.order];
  return query;
}
