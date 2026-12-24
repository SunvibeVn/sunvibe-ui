import type { PublicListingQuery } from "../types";

import { LAST_HOME_PAGE } from "./home-listings-state";
import { CODE_VALUE, type SearchOrder, firstRent, toListQuery } from "./search-state";

// The home page's address (listing-search E07-S9 spec 3.1; BR-3, BR-15, BR-20; E07S9-D8, P8): the search page's own
// names, `ward` or `province`, `rent-from`, `rent-to`, `sort` and `page`, what is read from them before the catalog is
// known, the four ranges, the addresses the page builds and the list query of a home search.

/** The id of the home block, the fragment of the links that open at it (BR-15). */
export const HOME_LISTINGS_ID = "home-listings";

/** The id of "Sắp xếp:", which gets the focus back after a sort (spec 3.3; E07S9-P7). */
export const HOME_SORT_ID = "home-sort";

/** One value of "Khu vực": a ward, or a whole province. */
export type HomeArea = { kind: "ward" | "province"; code: string };

/** The four options of "Khoảng giá" (BR-3, LS-27). */
export type HomeRange = "range1" | "range2" | "range3" | "range4";

/** The four ranges, both ends inclusive, null for an absent end (spec 3.1). */
export const HOME_RANGES: readonly { key: HomeRange; rentFrom: number | null; rentTo: number | null }[] = [
  { key: "range1", rentFrom: null, rentTo: 4_999_999 },
  { key: "range2", rentFrom: 5_000_000, rentTo: 7_999_999 },
  { key: "range3", rentFrom: 8_000_000, rentTo: 11_999_999 },
  { key: "range4", rentFrom: 12_000_000, rentTo: null },
];

/**
 * What a home address holds before the catalog is read: every `ward` and `province` value in its pattern, in address
 * order over both names (repeats kept), the range its two rents make exactly, the first order of the two the address
 * writes, and the first page from 1 to 50 (page 1 with none).
 */
export type RawHomeSearch = { areas: HomeArea[]; range: HomeRange | null; order: SearchOrder; page: number };

/** A home search as applied: the area the catalog offers, with the province it lies in, and the rest as read. */
export type HomeSearch = {
  area: (HomeArea & { provinceCode: string }) | null;
  range: HomeRange | null;
  order: SearchOrder;
  page: number;
};

/** A page written in decimal digits, leading zeros allowed: 1 to 99, checked against the last page after. */
const PAGE_VALUE = /^0*([1-9][0-9]?)$/;

/** The two orders the address writes; the default order is written by no `sort`. */
const ADDRESS_ORDERS: readonly SearchOrder[] = ["rent-asc", "rent-desc"];

/**
 * The page the block shows: the first value of `page`, in address order, that is a page from 1 to 50 written in decimal
 * digits (leading zeros read); with none, page 1, and never a redirect (listing-search E07-S13 E07S13-D2).
 */
function homePage(values: readonly string[]): number {
  for (const candidate of values) {
    const digits = PAGE_VALUE.exec(candidate)?.[1];
    if (digits === undefined) continue;
    const page = Number(digits);
    if (page <= LAST_HOME_PAGE) return page;
  }
  return 1;
}

/** The range the first valid value of each rent makes, end for end, or null: half a range is none (spec 3.1). */
function rangeOf(rentFrom: number | null, rentTo: number | null): HomeRange | null {
  return HOME_RANGES.find((range) => range.rentFrom === rentFrom && range.rentTo === rentTo)?.key ?? null;
}

/**
 * The values of a home address (spec 3.1). Every other value and every other parameter, the old search card's `type`,
 * `area`, `minPrice` and `maxPrice` included, is left out: no error, no redirect, nothing sent (BR-20; E-21, E-27).
 * Which area applies is the catalog's (home-area-model.ts). Read from the query text (`queryTextOf`, E07S9-P8).
 */
export function parseHomeSearch(queryText: string): RawHomeSearch {
  const query = new URLSearchParams(queryText);
  const areas: HomeArea[] = [];
  for (const [name, value] of query) {
    if ((name === "ward" || name === "province") && CODE_VALUE.test(value)) areas.push({ kind: name, code: value });
  }
  return {
    areas,
    range: rangeOf(firstRent(query.getAll("rent-from")), firstRent(query.getAll("rent-to"))),
    order: query.getAll("sort").find((value): value is SearchOrder => ADDRESS_ORDERS.includes(value as SearchOrder)) ?? "latest",
    page: homePage(query.getAll("page")),
  };
}

/** The two rents of a range, each null when absent; both null for no range. */
function rentsOf(range: HomeRange | null): { rentFrom: number | null; rentTo: number | null } {
  const found = HOME_RANGES.find(({ key }) => key === range);
  return { rentFrom: found?.rentFrom ?? null, rentTo: found?.rentTo ?? null };
}

/**
 * The address of a home search (spec 3.1, US-11 AC-12): `/` and the applied values only, in this order: `province` or
 * `ward`, `rent-from`, `rent-to`, `sort` when not the default order, `page` when not 1; with nothing applied, `/`. No
 * fragment: the links that open at the list add it.
 */
export function homeHref(search: { area: HomeArea | null; range: HomeRange | null; order: SearchOrder; page: number }): string {
  const query = new URLSearchParams();
  if (search.area) query.append(search.area.kind, search.area.code);
  const { rentFrom, rentTo } = rentsOf(search.range);
  if (rentFrom !== null) query.append("rent-from", String(rentFrom));
  if (rentTo !== null) query.append("rent-to", String(rentTo));
  if (search.order !== "latest") query.append("sort", search.order);
  if (search.page > 1) query.append("page", String(search.page));
  const text = query.toString();
  return text ? `/?${text}` : "/";
}

/** The values of the form's two boxes, as their options write them ("" for the empty option). */
export type HomeBoxes = { area: string; range: string };

/** A pending choice of the boxes, bound to the applied area and range it was made on (`boxesKey`; E07S9-P5). */
export type HomeChoice = HomeBoxes & { madeOn: string };

/** The boxes the applied search fills. */
function appliedBoxes(applied: HomeSearch): HomeBoxes {
  return { area: applied.area ? `${applied.area.kind}:${applied.area.code}` : "", range: applied.range ?? "" };
}

/** The applied area and range, the part of a search the boxes show: a sort or a page change keeps it. */
export function boxesKey(applied: HomeSearch): string {
  const { area, range } = appliedBoxes(applied);
  return `${area}|${range}`;
}

/**
 * What the boxes show (spec 3.2; E07S9-D11): a pending choice while the applied area and range are those it was made on,
 * so it survives a sort and a page change; else the applied values, so a choice of another search never comes back.
 */
export function shownBoxes(choice: HomeChoice | null, applied: HomeSearch): HomeBoxes {
  return choice !== null && choice.madeOn === boxesKey(applied) ? { area: choice.area, range: choice.range } : appliedBoxes(applied);
}

/**
 * The list query of a home search, as the search page sends the same place, rents, order and page (spec 3.5): a ward as
 * `province` and `ward`, a whole province as `province`, through `toListQuery`.
 */
export function homeListQuery(search: HomeSearch): PublicListingQuery {
  const { area } = search;
  return toListQuery({
    province: area ? { code: area.provinceCode } : null,
    wards: area?.kind === "ward" ? [{ code: area.code }] : [],
    ...rentsOf(search.range),
    order: search.order,
    page: search.page,
  });
}
