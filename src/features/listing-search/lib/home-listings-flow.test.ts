import { afterEach, describe, expect, it, vi } from "vitest";

import type { CatalogResult, PlaceCatalog, PublicListingsResult, PublicProvince, PublicWard } from "../types";

import { HOME_LOAD_LIMIT_MS, type HomeCatalogResult, decideHomeCatalog, decideHomeListings } from "./home-listings-flow";
import type { RawHomeSearch } from "./home-search-state";
import { cards, listOf } from "./public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA } from "./search-place.test-support";

// The home list's states (listing-search E07-S13 spec E07S13-D4, D7; AC-1, AC-3, AC-5, AC-6, AC-8): off, shown, empty,
// past-end and failed, decided from one read of the given page; and the home page's one load (listing-search E07-S9 spec
// 3.5; E07S9-D9, P14): the catalog, the list beside it or after it, ten seconds in all.
const ok = (list: ReturnType<typeof listOf>): PublicListingsResult => ({ kind: "ok", list });

const CATALOG: PlaceCatalog = { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU, SON_TRA, HOA_VANG]]]) };
const readCatalog = async (): Promise<HomeCatalogResult> => ({ kind: "ok", catalog: CATALOG });

/** A home address with no area, range or order, at `page`. */
const rawOf = (page: number, overrides: Partial<RawHomeSearch> = {}): RawHomeSearch => ({
  areas: [],
  range: null,
  order: "latest",
  page,
  ...overrides,
});

/** A promise and the function that settles it. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** A value given after `ms` of the (fake) clock. */
const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

afterEach(() => {
  vi.useRealTimers();
});

describe("decideHomeListings", () => {
  it("decideHomeListings_switchOff_offNoRead", async () => {
    const read = vi.fn(async () => ok(listOf(cards(3))));
    const catalog = vi.fn(readCatalog);

    await expect(decideHomeListings({ enabled: false, search: rawOf(1), readCatalog: catalog, read })).resolves.toEqual({
      kind: "off",
    });

    expect(read).not.toHaveBeenCalled();
    expect(catalog).not.toHaveBeenCalled();
  });

  it("decideHomeListings_countZero_emptyOnAnyPage", async () => {
    for (const page of [1, 2, 50]) {
      const read = async () => ok(listOf([]));

      await expect(decideHomeListings({ enabled: true, search: rawOf(page), readCatalog, read }), String(page)).resolves.toEqual({
        kind: "empty",
      });
    }
  });

  it("decideHomeListings_noCardsPastPageOne_pastEnd", async () => {
    await expect(
      decideHomeListings({ enabled: true, search: rawOf(3), readCatalog, read: async () => ok(listOf([], { count: 25 })) }),
    ).resolves.toEqual({ kind: "past-end", count: 25, countCapped: false });
    await expect(
      decideHomeListings({
        enabled: true,
        search: rawOf(50),
        readCatalog,
        read: async () => ok(listOf([], { count: 1000, countCapped: true })),
      }),
    ).resolves.toEqual({ kind: "past-end", count: 1000, countCapped: true });
  });

  it("decideHomeListings_cards_shownWithTotalPages", async () => {
    const cases: Array<[number, ReturnType<typeof listOf>, number]> = [
      [1, listOf(cards(3)), 1],
      [1, listOf(cards(20), { count: 20 }), 1],
      [1, listOf(cards(20), { count: 21, hasNext: true }), 2],
      [2, listOf(cards(20), { count: 57, hasNext: true }), 3],
      [50, listOf(cards(20), { count: 1000, countCapped: true }), 50],
    ];
    for (const [page, list, totalPages] of cases) {
      await expect(
        decideHomeListings({ enabled: true, search: rawOf(page), readCatalog, read: async () => ok(list) }),
        String(list.count),
      ).resolves.toEqual({ kind: "shown", page, totalPages, list });
    }
  });

  it("decideHomeListings_failedRead_failedNeverEmpty", async () => {
    const reads: Array<[string, () => Promise<PublicListingsResult>]> = [
      ["a failed result", async () => ({ kind: "failed" })],
      ["a read that throws", async () => Promise.reject(new Error("read failed"))],
      ["page 1 with a count and no card", async () => ok(listOf([], { count: 3 }))],
    ];
    for (const [name, read] of reads) {
      await expect(decideHomeListings({ enabled: true, search: rawOf(1), readCatalog, read }), name).resolves.toEqual({
        kind: "failed",
      });
    }
  });

  it("decideHomeListings_readsTheGivenPageOnce", async () => {
    const read = vi.fn(async () => ok(listOf(cards(2), { count: 142, hasNext: true })));

    await decideHomeListings({ enabled: true, search: rawOf(7), readCatalog, read });

    expect(read.mock.calls).toEqual([[{ page: 7 }]]);
  });

  it("decideHomeListings_appliedSearch_sentAsTheSearchPageSends", async () => {
    const read = vi.fn(async () => ok(listOf(cards(2), { count: 22, hasNext: true })));
    const search = rawOf(2, {
      areas: [
        { kind: "ward", code: "99999" },
        { kind: "ward", code: "20242" },
      ],
      range: "range2",
      order: "rent-asc",
    });

    await decideHomeListings({ enabled: true, search, readCatalog, read });

    expect(read.mock.calls).toEqual([
      [{ page: 2, province: "48", ward: ["20242"], rentFrom: 5_000_000, rentTo: 7_999_999, sort: "RENT_ASC" }],
    ]);
  });

  it("decideHomeListings_catalogFails_failed", async () => {
    for (const [name, search] of [
      ["no area in the address", rawOf(1)],
      ["an area in the address", rawOf(1, { areas: [{ kind: "ward", code: "20194" }] })],
    ] as const) {
      const read = vi.fn(async () => ok(listOf(cards(3))));

      await expect(
        decideHomeListings({ enabled: true, search, readCatalog: async () => ({ kind: "failed" }), read }),
        name,
      ).resolves.toEqual({ kind: "failed" });
      await expect(
        decideHomeListings({ enabled: true, search, readCatalog: async () => Promise.reject(new Error("catalog")), read }),
        name,
      ).resolves.toEqual({ kind: "failed" });
    }
  });

  it("decideHomeListings_noAreaValue_listBesideCatalog", async () => {
    const catalog = deferred<HomeCatalogResult>();
    const read = vi.fn(async () => ok(listOf(cards(3))));

    const outcome = decideHomeListings({ enabled: true, search: rawOf(1, { range: "range4" }), readCatalog: () => catalog.promise, read });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

    // The list is asked before the catalog answers.
    expect(read.mock.calls).toEqual([[{ page: 1, rentFrom: 12_000_000 }]]);
    catalog.resolve({ kind: "ok", catalog: CATALOG });
    await expect(outcome).resolves.toMatchObject({ kind: "shown" });
  });

  it("decideHomeListings_areaValue_listAfterCatalog", async () => {
    const catalog = deferred<HomeCatalogResult>();
    const read = vi.fn(async () => ok(listOf(cards(3))));

    const outcome = decideHomeListings({
      enabled: true,
      search: rawOf(1, { areas: [{ kind: "ward", code: "20194" }] }),
      readCatalog: () => catalog.promise,
      read,
    });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

    expect(read).not.toHaveBeenCalled();
    catalog.resolve({ kind: "ok", catalog: CATALOG });
    await expect(outcome).resolves.toMatchObject({ kind: "shown" });
    expect(read.mock.calls).toEqual([[{ page: 1, province: "48", ward: ["20194"] }]]);
  });

  it("decideHomeListings_tenSecondsInAll_failed", async () => {
    vi.useFakeTimers();
    const read = vi.fn(() => after(6_000, ok(listOf(cards(3)))));
    let settled = false;

    const outcome = decideHomeListings({
      enabled: true,
      search: rawOf(1, { areas: [{ kind: "ward", code: "20194" }] }),
      readCatalog: () => after<HomeCatalogResult>(6_000, { kind: "ok", catalog: CATALOG }),
      read,
    }).then((state) => {
      settled = true;
      return state;
    });

    await vi.advanceTimersByTimeAsync(6_000);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_900);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toBe(true);
    await expect(outcome).resolves.toEqual({ kind: "failed" });
    expect(HOME_LOAD_LIMIT_MS).toBe(10_000);
  });

  it("decideHomeListings_quickAnswer_noTimerLeft", async () => {
    vi.useFakeTimers();

    await decideHomeListings({ enabled: true, search: rawOf(1), readCatalog, read: async () => ok(listOf(cards(3))) });
    await decideHomeListings({ enabled: true, search: rawOf(1), readCatalog, read: async () => ({ kind: "failed" }) });

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("decideHomeCatalog", () => {
  const BA_DINH: PublicWard = { code: "00004", name: "Ba Đình", type: "WARD" };
  const provincesOk = (items: PublicProvince[]) => async (): Promise<CatalogResult<PublicProvince>> => ({ kind: "ok", items });
  const wardsOk = (items: PublicWard[]): CatalogResult<PublicWard> => ({ kind: "ok", items });

  it("decideHomeCatalog_everyWardList_readOnceInParallel", async () => {
    const lists = { "48": deferred<CatalogResult<PublicWard>>(), "01": deferred<CatalogResult<PublicWard>>() };
    const readWards = vi.fn((code: string) => lists[code as keyof typeof lists].promise);

    const outcome = decideHomeCatalog({ readProvinces: provincesOk([DA_NANG, HA_NOI]), readWards });
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

    // Both lists are asked before either answers.
    expect(readWards.mock.calls).toEqual([["48"], ["01"]]);
    lists["01"].resolve(wardsOk([BA_DINH]));
    lists["48"].resolve(wardsOk([HAI_CHAU, SON_TRA]));
    await expect(outcome).resolves.toEqual({
      kind: "ok",
      catalog: {
        provinces: [DA_NANG, HA_NOI],
        wardsByProvince: new Map([
          ["48", [HAI_CHAU, SON_TRA]],
          ["01", [BA_DINH]],
        ]),
      },
    });
    expect(readWards).toHaveBeenCalledTimes(2);

    // A province without a ward beside one with wards: the catalog can be used.
    await expect(
      decideHomeCatalog({
        readProvinces: provincesOk([DA_NANG, HA_NOI]),
        readWards: async (code) => wardsOk(code === "48" ? [HAI_CHAU] : []),
      }),
    ).resolves.toEqual({
      kind: "ok",
      catalog: {
        provinces: [DA_NANG, HA_NOI],
        wardsByProvince: new Map([
          ["48", [HAI_CHAU]],
          ["01", []],
        ]),
      },
    });
  });

  it("decideHomeCatalog_failedOrEmpty_failed", async () => {
    const cases: Array<[string, Parameters<typeof decideHomeCatalog>[0]]> = [
      ["a failed province list", { readProvinces: async () => ({ kind: "failed" }), readWards: async () => wardsOk([HAI_CHAU]) }],
      [
        "a province list that throws",
        { readProvinces: async () => Promise.reject(new Error("provinces")), readWards: async () => wardsOk([HAI_CHAU]) },
      ],
      ["no province", { readProvinces: provincesOk([]), readWards: async () => wardsOk([HAI_CHAU]) }],
      [
        "a failed ward list",
        {
          readProvinces: provincesOk([DA_NANG, HA_NOI]),
          readWards: async (code) => (code === "01" ? { kind: "failed" } : wardsOk([HAI_CHAU])),
        },
      ],
      [
        "a ward list that throws",
        { readProvinces: provincesOk([DA_NANG]), readWards: async () => Promise.reject(new Error("wards")) },
      ],
      ["no ward at all", { readProvinces: provincesOk([DA_NANG, HA_NOI]), readWards: async () => wardsOk([]) }],
    ];
    for (const [name, reads] of cases) {
      await expect(decideHomeCatalog(reads), name).resolves.toEqual({ kind: "failed" });
    }
  });

  it("decideHomeCatalog_tenSecondsInAll_failed", async () => {
    vi.useFakeTimers();
    const readWards = vi.fn(() => after(6_000, wardsOk([HAI_CHAU])));
    let settled = false;

    const outcome = decideHomeCatalog({
      readProvinces: () => after<CatalogResult<PublicProvince>>(6_000, { kind: "ok", items: [DA_NANG] }),
      readWards,
    }).then((result) => {
      settled = true;
      return result;
    });

    await vi.advanceTimersByTimeAsync(6_000);
    expect(readWards).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_900);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toBe(true);
    await expect(outcome).resolves.toEqual({ kind: "failed" });
  });

  it("decideHomeCatalog_quickAnswer_noTimerLeft", async () => {
    vi.useFakeTimers();

    await decideHomeCatalog({ readProvinces: provincesOk([DA_NANG]), readWards: async () => wardsOk([HAI_CHAU]) });
    await decideHomeCatalog({ readProvinces: async () => ({ kind: "failed" }), readWards: async () => wardsOk([]) });

    expect(vi.getTimerCount()).toBe(0);
  });
});
