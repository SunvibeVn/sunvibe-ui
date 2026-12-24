import { paginationRange } from "@/components/ui/pagination-range";

import type {
  CatalogResult,
  PlaceCatalog,
  PublicListingList,
  PublicListingQuery,
  PublicListingsResult,
  PublicProvince,
  PublicWard,
} from "../types";

import {
  LAST_SEARCH_PAGE,
  MAX_WARDS,
  type RawSearchQuery,
  type SearchOrder,
  appliedHref,
  parseSearchQuery,
  toListQuery,
} from "./search-state";

/** The cards of one page of the API (E07S13-D7). */
const PAGE_SIZE = 20;

/**
 * The values a search page applies (spec 3.2; E07-S9 spec 3.6): the catalog's province and wards, the two rents (each
 * null when not applied, both null for an inverted pair), the order and the page.
 */
export type AppliedSearch = {
  province: PublicProvince | null;
  wards: PublicWard[];
  rentFrom: number | null;
  rentTo: number | null;
  order: SearchOrder;
  page: number;
};

/**
 * What one opening of the search page answers (spec 3.3): the not-found answer (switch off), a move to a canonical
 * page 1, the failure, or the page with no card or with cards. `provinces` and `provinceWards` (the applied
 * province's wards, none without a province) feed the filter panel; `rentIgnored` says that the address held an
 * inverted pair, dropped (E07-S9 spec 3.6); `catalog` holds every ward list read, for the place of the cards (spec 3.8).
 */
export type SearchPageOutcome =
  | { kind: "off" }
  | { kind: "redirect"; href: string }
  | { kind: "failed" }
  | { kind: "empty"; applied: AppliedSearch; rentIgnored: boolean; provinces: PublicProvince[]; provinceWards: PublicWard[] }
  | {
      kind: "shown";
      applied: AppliedSearch;
      rentIgnored: boolean;
      provinces: PublicProvince[];
      provinceWards: PublicWard[];
      catalog: PlaceCatalog;
      list: PublicListingList;
      totalPages: number;
    };

/** The reads of one opening, injected: the switch, the catalog's provinces and one province's wards, and the list. */
export type SearchPageReads = {
  enabled: boolean;
  readProvinces: () => Promise<CatalogResult<PublicProvince>>;
  readWards: (code: string) => Promise<CatalogResult<PublicWard>>;
  readList: (query: PublicListingQuery) => Promise<PublicListingsResult>;
};

/** A read that failed: every other outcome than a usable answer, a throw included (spec 3.3). */
class FailedRead extends Error {}

async function itemsOf<T>(read: Promise<CatalogResult<T>>): Promise<T[]> {
  const result = await read;
  if (result.kind !== "ok") throw new FailedRead();
  return result.items;
}

/** A catalog list by code, the first entry of a code winning: the list is walked once, however many values are looked up. */
function byCode<T extends { code: string }>(items: readonly T[]): ReadonlyMap<string, T> {
  const table = new Map<string, T>();
  for (const item of items) {
    const { code } = item;
    if (!table.has(code)) table.set(code, item);
  }
  return table;
}

/** The first value, in address order, that the catalog's province list holds; null with none. */
function heldProvince(raw: RawSearchQuery, provinces: ReadonlyMap<string, PublicProvince>): PublicProvince | null {
  for (const code of raw.provinces) {
    const province = provinces.get(code);
    if (province) return province;
  }
  return null;
}

/** The ward values the province's list holds, in address order, each once, the first 10 (BR-6, E-12, E-13). */
function heldWards(raw: RawSearchQuery, provinceWards: ReadonlyMap<string, PublicWard>): PublicWard[] {
  const applied: PublicWard[] = [];
  const taken = new Set<string>();
  for (const code of raw.wards) {
    if (applied.length === MAX_WARDS) break;
    const ward = taken.has(code) ? undefined : provinceWards.get(code);
    if (!ward) continue;
    taken.add(code);
    applied.push(ward);
  }
  return applied;
}

/** The applied province, its ward list as the filter panel shows it, and that list by code. */
type Place = { province: PublicProvince | null; provinceWards: PublicWard[]; wardsByCode: ReadonlyMap<string, PublicWard> };

const noPlace = (): Place => ({ province: null, provinceWards: [], wardsByCode: new Map() });

/** The ward lists read in one opening, by province code: each list is read once. */
type ReadWardLists = Map<string, PublicWard[]>;

/**
 * The applied province and its ward list (spec 3.2, 3.3 step 3). A province held by the catalog: its ward list, read
 * once. No such province but ward values (a ward-only address): the ward list of every province, in parallel, each
 * read once; the first ward value in address order that one of them holds decides the province (E07S8-D3); with
 * none held, no place filter. Neither: no ward read. A failed ward read fails the page. Each list read joins `read`.
 */
async function placeOf(
  raw: RawSearchQuery,
  provinces: readonly PublicProvince[],
  readWards: SearchPageReads["readWards"],
  read: ReadWardLists,
): Promise<Place> {
  const wardsOf = async (province: PublicProvince): Promise<Place> => {
    const provinceWards = await itemsOf(readWards(province.code));
    read.set(province.code, provinceWards);
    return { province, provinceWards, wardsByCode: byCode(provinceWards) };
  };
  const provincesByCode = byCode(provinces);
  const province = heldProvince(raw, provincesByCode);
  if (province) return wardsOf(province);
  if (raw.wards.length === 0) return noPlace();
  const places = await Promise.all([...provincesByCode.values()].map(wardsOf));
  for (const code of raw.wards) {
    const place = places.find(({ wardsByCode }) => wardsByCode.has(code));
    if (place) return place;
  }
  return noPlace();
}

/**
 * The ward lists of the provinces the cards name, found by name, that were not read yet: each read once, in parallel,
 * after the list (E07-S9 spec 3.8; E07S9-D12). A card without a place, or whose province the catalog does not hold,
 * asks for no read. A failed read fails the page, as every catalog read there (E-15).
 */
async function readCardWardLists(
  cards: PublicListingList["cards"],
  provinces: readonly PublicProvince[],
  readWards: SearchPageReads["readWards"],
  read: ReadWardLists,
): Promise<void> {
  const byName = new Map<string, PublicProvince>();
  for (const province of provinces) if (!byName.has(province.name)) byName.set(province.name, province);
  const unread = new Map<string, PublicProvince>();
  for (const card of cards) {
    const province = card.provinceName === null ? undefined : byName.get(card.provinceName);
    if (province && !read.has(province.code)) unread.set(province.code, province);
  }
  const lists = await Promise.all([...unread.values()].map(async (province) => [province.code, await itemsOf(readWards(province.code))] as const));
  for (const [code, wards] of lists) read.set(code, wards);
}

async function decide(queryText: string, reads: SearchPageReads): Promise<SearchPageOutcome> {
  if (!reads.enabled) return { kind: "off" };
  const raw = parseSearchQuery(queryText);
  const provinces = await itemsOf(reads.readProvinces());
  const read: ReadWardLists = new Map();
  const { province, provinceWards, wardsByCode } = await placeOf(raw, provinces, reads.readWards, read);
  const place = { province, wards: heldWards(raw, wardsByCode), order: raw.order };
  // "From" above "to": both dropped, and the page says so (E07-S9 spec 3.6; US-3 AC-6, E-2). Equal ends are a range.
  const rentIgnored = raw.rentFrom !== null && raw.rentTo !== null && raw.rentFrom > raw.rentTo;
  const rents = rentIgnored ? { rentFrom: null, rentTo: null } : { rentFrom: raw.rentFrom, rentTo: raw.rentTo };
  // Both redirect targets keep the rents as read, an inverted pair included, so that page 1 drops it and says so (spec
  // 3.6, the one target that is not canonical).
  const target = { ...place, rentFrom: raw.rentFrom, rentTo: raw.rentTo, page: 1 };
  // A page given with no valid value (above 50 included): page 1, before the list is read (E07S8-D4).
  if (raw.pageGiven && raw.page === null) return { kind: "redirect", href: appliedHref(target) };
  const applied: AppliedSearch = { ...place, ...rents, page: raw.page ?? 1 };
  const result = await reads.readList(toListQuery(applied));
  if (result.kind !== "ok") return { kind: "failed" };
  const { list } = result;
  if (list.cards.length === 0) {
    // Past the end (count 0 included) above page 1: page 1 of the same search. Page 1 always holds cards when the count
    // is not 0; an answer that says otherwise is no answer to show.
    if (applied.page > 1) return { kind: "redirect", href: appliedHref(target) };
    return list.count === 0 ? { kind: "empty", applied, rentIgnored, provinces, provinceWards } : { kind: "failed" };
  }
  await readCardWardLists(list.cards, provinces, reads.readWards, read);
  const { totalPages } = paginationRange(applied.page, PAGE_SIZE, list.count);
  return {
    kind: "shown",
    applied,
    rentIgnored,
    provinces,
    provinceWards,
    catalog: { provinces, wardsByProvince: read },
    list,
    totalPages: Math.min(LAST_SEARCH_PAGE, totalPages),
  };
}

/**
 * The decision of one opening of the search page (listing-search E07-S8 spec 3.2, 3.3; E07S8-D2 to D5; E07-S9 spec
 * 3.6, 3.8), in the read order of spec 3.3: the switch (off: no read), the provinces, the ward lists, a malformed page's
 * redirect, the list, then a page past the end's redirect, and last the ward lists of the provinces the cards name that
 * were not read. Any failed read, or one that throws, is `failed` (the route's error page), never the empty sentence.
 * It never throws.
 */
export async function decideSearchPage(queryText: string, reads: SearchPageReads): Promise<SearchPageOutcome> {
  try {
    return await decide(queryText, reads);
  } catch {
    return { kind: "failed" };
  }
}

/** The kept outcomes of each request by query text; an entry goes with its request. */
const keptOutcomes = new WeakMap<object, Map<string, SearchPageOutcome>>();

/**
 * One load per request for a redirect and a failure (spec 3.3; E07S8-D26). After the page redirects or throws, Next
 * renders the head again in the same request, where React's `cache` starts empty, and a second load would read every
 * source again. `request` is an object that belongs to one request alone, so nothing passes from one request to another.
 * Never kept: a page with cards or an empty sentence, whose head is not rendered again, and a load still running.
 */
export async function loadOncePerRequest(
  request: object,
  queryText: string,
  load: () => Promise<SearchPageOutcome>,
): Promise<SearchPageOutcome> {
  const kept = keptOutcomes.get(request)?.get(queryText);
  if (kept) return kept;
  const outcome = await load();
  if (outcome.kind === "redirect" || outcome.kind === "failed") {
    const outcomes = keptOutcomes.get(request) ?? new Map<string, SearchPageOutcome>();
    keptOutcomes.set(request, outcomes.set(queryText, outcome));
  }
  return outcome;
}
