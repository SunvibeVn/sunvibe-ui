import { paginationRange } from "@/components/ui/pagination-range";

import type {
  CatalogResult,
  PlaceCatalog,
  PublicListingQuery,
  PublicListingsResult,
  PublicProvince,
  PublicWard,
} from "../types";

import { appliedHomeSearch } from "./home-area-model";
import { type HomeListingsState, LAST_HOME_PAGE } from "./home-listings-state";
import { type RawHomeSearch, homeListQuery } from "./home-search-state";

/** The cards of one page of the API (E07S13-D7). */
const PAGE_SIZE = 20;

/**
 * The home page's one limit (listing-search BR-16; E07-S9 spec 3.5, E07S9-P14): the catalog load and the list decision
 * each end after this time at the latest, whatever is missing then counting as failed. Each read keeps its own limit.
 */
export const HOME_LOAD_LIMIT_MS = 10_000;

/** The catalog of the home page, read whole, or one failure for every outcome the page cannot use. */
export type HomeCatalogResult = { kind: "ok"; catalog: PlaceCatalog } | { kind: "failed" };

/** The catalog's two reads, injected: the province list and one province's ward list. */
type CatalogReads = {
  readProvinces: () => Promise<CatalogResult<PublicProvince>>;
  readWards: (code: string) => Promise<CatalogResult<PublicWard>>;
};

/**
 * `work`, or `failed` once the limit has passed, whichever comes first. `work` never rejects; the timer is cleared as
 * soon as either ends, so no timer outlives the decision.
 */
async function withinLimit<T>(work: Promise<T>, failed: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(failed), HOME_LOAD_LIMIT_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** A catalog list, or null for a failed read or one that throws. */
async function itemsOf<T>(read: () => Promise<CatalogResult<T>>): Promise<T[] | null> {
  try {
    const result = await read();
    return result.kind === "ok" ? result.items : null;
  } catch {
    return null;
  }
}

async function readCatalog(reads: CatalogReads): Promise<HomeCatalogResult> {
  const listed = await itemsOf(reads.readProvinces);
  if (listed === null) return { kind: "failed" };
  // A code listed twice is one province, its first entry kept, and its ward list read once.
  const provinces: PublicProvince[] = [];
  const codes = new Set<string>();
  for (const province of listed) {
    if (codes.has(province.code)) continue;
    codes.add(province.code);
    provinces.push(province);
  }
  if (provinces.length === 0) return { kind: "failed" };
  const lists = await Promise.all(provinces.map((province) => itemsOf(() => reads.readWards(province.code))));
  const wardsByProvince = new Map<string, PublicWard[]>();
  for (const [index, wards] of lists.entries()) {
    if (wards === null) return { kind: "failed" };
    wardsByProvince.set(provinces[index].code, wards);
  }
  // A catalog without any ward cannot be used (BR-16; E07S9-D9).
  if (lists.every((wards) => wards?.length === 0)) return { kind: "failed" };
  return { kind: "ok", catalog: { provinces, wardsByProvince } };
}

/**
 * The home page's catalog (listing-search E07-S9 spec 3.5; E07S9-D9, P14): the province list, then the ward list of
 * every province, in parallel, each once. A failed list, one that throws, a catalog without a province or without any
 * ward, or 10 seconds in all, is `failed`: no form, and the block fails. It never throws.
 */
export function decideHomeCatalog(reads: CatalogReads): Promise<HomeCatalogResult> {
  return withinLimit(readCatalog(reads), { kind: "failed" });
}

/** One read of the list, `failed` when it throws. */
async function readOnce(
  read: (query: PublicListingQuery) => Promise<PublicListingsResult>,
  query: PublicListingQuery,
): Promise<PublicListingsResult> {
  try {
    return await read(query);
  } catch {
    return { kind: "failed" };
  }
}

/** The catalog of the load, `failed` when it throws. */
async function catalogOnce(readCatalogOf: () => Promise<HomeCatalogResult>): Promise<HomeCatalogResult> {
  try {
    return await readCatalogOf();
  } catch {
    return { kind: "failed" };
  }
}

/** The state of one page's answer (listing-search E07-S13 spec E07S13-D4, D7). */
function stateOf(result: PublicListingsResult, page: number): HomeListingsState {
  if (result.kind !== "ok") return { kind: "failed" };
  const { list } = result;
  if (list.count === 0) return { kind: "empty" };
  if (list.cards.length === 0) {
    // Page 1 always holds cards when the count is not 0; an answer that says otherwise is no answer to show.
    return page > 1 ? { kind: "past-end", count: list.count, countCapped: list.countCapped } : { kind: "failed" };
  }
  const { totalPages } = paginationRange(page, PAGE_SIZE, list.count);
  return { kind: "shown", page, totalPages: Math.min(LAST_HOME_PAGE, totalPages), list };
}

async function decide(input: {
  search: RawHomeSearch;
  readCatalog: () => Promise<HomeCatalogResult>;
  read: (query: PublicListingQuery) => Promise<PublicListingsResult>;
}): Promise<HomeListingsState> {
  const { search } = input;
  if (search.areas.length === 0) {
    // No area value: the applied area is none whatever the catalog holds, so the list is read beside it.
    const query = homeListQuery({ area: null, range: search.range, order: search.order, page: search.page });
    const [catalog, result] = await Promise.all([catalogOnce(input.readCatalog), readOnce(input.read, query)]);
    return catalog.kind === "ok" ? stateOf(result, search.page) : { kind: "failed" };
  }
  // An area value: the applied area comes from the catalog, so the list is read after it.
  const catalog = await catalogOnce(input.readCatalog);
  if (catalog.kind !== "ok") return { kind: "failed" };
  const result = await readOnce(input.read, homeListQuery(appliedHomeSearch(search, catalog.catalog)));
  return stateOf(result, search.page);
}

/**
 * The state of the home block for one opening (listing-search E07-S13 spec E07S13-D4, D7; E07-S9 spec 3.4, 3.5;
 * E07S9-D9, P14): with the switch off, nothing and no read. Otherwise the catalog and one read of the list with the
 * applied search, beside the catalog when the address holds no area value, after it when it does. An unread catalog,
 * a failed list read, one that throws, or 10 seconds in all, is the failure, never the empty sentence; a count of 0 is
 * empty on any page; no card past page 1 is past the end; total pages are min(50, ceil(count / 20)). It never throws.
 */
export async function decideHomeListings(input: {
  enabled: boolean;
  search: RawHomeSearch;
  readCatalog: () => Promise<HomeCatalogResult>;
  read: (query: PublicListingQuery) => Promise<PublicListingsResult>;
}): Promise<HomeListingsState> {
  if (!input.enabled) return { kind: "off" };
  return withinLimit(decide(input), { kind: "failed" });
}
