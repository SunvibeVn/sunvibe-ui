import { describe, expect, it, vi } from "vitest";

import type { CatalogResult, PublicListingQuery, PublicListingsResult, PublicProvince, PublicWard } from "../types";

import { cards, listOf } from "./public-listing-card.test-support";
import { type SearchPageOutcome, decideSearchPage, loadOncePerRequest } from "./search-page-flow";

// The decision of a search page (listing-search E07-S8 spec 3.2, 3.3; E07S8-D2 to D5; S8-AC-13, S8-AC-19, S8-AC-20),
// with the three reads injected and recorded in the order they are made: switch, provinces, ward lists, a malformed
// page's redirect, the list, then off, redirect, failed, empty or shown.
const DA_NANG: PublicProvince = { code: "48", name: "Đà Nẵng" };
const HA_NOI: PublicProvince = { code: "01", name: "Hà Nội" };
const W = (code: string, name: string, type: PublicWard["type"] = "WARD"): PublicWard => ({ code, name, type });
const HAI_CHAU = W("20194", "Hải Châu");
const THANH_KHE = W("20197", "Thanh Khê");
const SON_TRA = W("20242", "Sơn Trà");
const HOA_VANG = W("20333", "Hòa Vang", "COMMUNE");
const PHUC_XA = W("00004", "Phúc Xá");
const BA_DINH = W("00001", "Ba Đình");
/** No rent applied. */
const NO_RENT = { rentFrom: null, rentTo: null } as const;
/** Twelve wards of Đà Nẵng beside the four named ones: 20300 to 20311. */
const MORE_DA_NANG = Array.from({ length: 12 }, (_, index) => W(`203${String(index).padStart(2, "0")}`, `Phường ${index}`));

type Catalog = { provinces: PublicProvince[]; wards: Record<string, PublicWard[]> };

const CATALOG: Catalog = {
  provinces: [DA_NANG, HA_NOI],
  wards: { "48": [HAI_CHAU, THANH_KHE, SON_TRA, HOA_VANG, ...MORE_DA_NANG], "01": [BA_DINH, PHUC_XA] },
};

/** The reads of one opening, recorded as "provinces", "wards:<code>" and "list:<query as JSON>". */
function reads(
  options: {
    enabled?: boolean;
    catalog?: Catalog;
    provinces?: () => Promise<CatalogResult<PublicProvince>>;
    wards?: (code: string) => Promise<CatalogResult<PublicWard>> | undefined;
    list?: (query: PublicListingQuery) => Promise<PublicListingsResult>;
  } = {},
) {
  const log: string[] = [];
  const catalog = options.catalog ?? CATALOG;
  return {
    log,
    deps: {
      enabled: options.enabled ?? true,
      readProvinces: async (): Promise<CatalogResult<PublicProvince>> => {
        log.push("provinces");
        return options.provinces ? options.provinces() : { kind: "ok", items: catalog.provinces };
      },
      readWards: async (code: string): Promise<CatalogResult<PublicWard>> => {
        log.push(`wards:${code}`);
        const injected = options.wards?.(code);
        if (injected) return injected;
        const items = catalog.wards[code];
        return items ? { kind: "ok", items } : { kind: "failed" };
      },
      readList: async (query: PublicListingQuery): Promise<PublicListingsResult> => {
        log.push(`list:${JSON.stringify(query)}`);
        return options.list ? options.list(query) : { kind: "ok", list: listOf(cards(3)) };
      },
    },
  };
}

describe("decideSearchPage", () => {
  it("decideSearchPage_switchOff_offNoRead", async () => {
    const { log, deps } = reads({ enabled: false });

    await expect(decideSearchPage("province=48&page=abc", deps)).resolves.toEqual({ kind: "off" });

    expect(log).toEqual([]);
  });

  it("decideSearchPage_provinceAndWards_readsInOrderAppliesHeldValues", async () => {
    const { log, deps } = reads({ list: async () => ({ kind: "ok", list: listOf(cards(20), { count: 57, hasNext: true }) }) });

    const outcome = await decideSearchPage("province=99&province=48&ward=20242&ward=20194&sort=rent-asc&page=2&x=1", deps);

    expect(log).toEqual([
      "provinces",
      "wards:48",
      `list:${JSON.stringify({ page: 2, province: "48", ward: ["20194", "20242"], sort: "RENT_ASC" })}`,
    ]);
    expect(outcome).toMatchObject({
      kind: "shown",
      applied: { province: DA_NANG, wards: [SON_TRA, HAI_CHAU], order: "rent-asc", page: 2 },
      provinces: [DA_NANG, HA_NOI],
      provinceWards: CATALOG.wards["48"],
    });

    // A province alone still reads its wards, for the filter panel's checkboxes. The cards name Đà Nẵng, whose ward list
    // was not read: it is read after the list, for the place of the cards (E07S9-D12).
    const second = reads();
    await decideSearchPage("province=01", second.deps);
    expect(second.log).toEqual(["provinces", "wards:01", `list:${JSON.stringify({ page: 1, province: "01" })}`, "wards:48"]);

    // No province and no ward: no ward list is read before the list.
    const third = reads();
    await decideSearchPage("", third.deps);
    expect(third.log).toEqual(["provinces", `list:${JSON.stringify({ page: 1 })}`, "wards:48"]);
  });

  it("decideSearchPage_wardsOutsideProvince_ignored", async () => {
    const { log, deps } = reads();

    const outcome = await decideSearchPage("province=01&ward=20194&ward=00004&ward=99999", deps);

    expect(log).toEqual([
      "provinces",
      "wards:01",
      `list:${JSON.stringify({ page: 1, province: "01", ward: ["00004"] })}`,
      "wards:48",
    ]);
    expect(outcome).toMatchObject({ kind: "shown", applied: { province: HA_NOI, wards: [PHUC_XA] } });
  });

  it("decideSearchPage_duplicateWards_eachOnceFirstTen", async () => {
    const { log, deps } = reads();
    const twelve = MORE_DA_NANG.map((ward) => ward.code);
    const address = ["province=48", "ward=20300", "ward=20300", "ward=20301", "ward=20300", ...twelve.slice(2).map((code) => `ward=${code}`)];

    const outcome = await decideSearchPage(address.join("&"), deps);

    const firstTen = twelve.slice(0, 10);
    expect(outcome).toMatchObject({ kind: "shown", applied: { wards: MORE_DA_NANG.slice(0, 10) } });
    expect(log[2]).toBe(`list:${JSON.stringify({ page: 1, province: "48", ward: firstTen })}`);
  });

  it("decideSearchPage_wardOnly_provinceFromFirstHeldWard", async () => {
    const { log, deps } = reads();

    const outcome = await decideSearchPage("ward=00004&ward=20194&ward=00001", deps);

    expect(log.slice(0, 3)).toEqual(["provinces", "wards:48", "wards:01"]);
    expect(log[3]).toBe(`list:${JSON.stringify({ page: 1, province: "01", ward: ["00001", "00004"] })}`);
    expect(outcome).toMatchObject({
      kind: "shown",
      applied: { province: HA_NOI, wards: [PHUC_XA, BA_DINH] },
      provinceWards: CATALOG.wards["01"],
    });
  });

  it("decideSearchPage_wardOnly_unknownFirstValue_nextHeldDecides", async () => {
    // Unknown, malformed and catalog-less values come first; the first value a list holds decides (E-12).
    const { log, deps } = reads();

    const outcome = await decideSearchPage("province=99&ward=77777&ward=2-0194&ward=&ward=20242&ward=00004&ward=20194", deps);

    expect(outcome).toMatchObject({ kind: "shown", applied: { province: DA_NANG, wards: [SON_TRA, HAI_CHAU] } });
    expect(log[log.length - 1]).toBe(`list:${JSON.stringify({ page: 1, province: "48", ward: ["20194", "20242"] })}`);
  });

  it("decideSearchPage_wardOnly_twelveValidWards_firstTenApplied", async () => {
    const { log, deps } = reads();
    const address = ["ward=00004", ...MORE_DA_NANG.map((ward) => `ward=${ward.code}`)].join("&");

    const outcome = await decideSearchPage(address, deps);

    // 00004 decides Hà Nội; every Đà Nẵng ward is outside it and ignored.
    expect(outcome).toMatchObject({ kind: "shown", applied: { province: HA_NOI, wards: [PHUC_XA] } });

    const second = reads();
    const daNangFirst = await decideSearchPage(
      [...MORE_DA_NANG.map((ward) => `ward=${ward.code}`), "ward=00004"].join("&"),
      second.deps,
    );
    expect(daNangFirst).toMatchObject({ kind: "shown", applied: { province: DA_NANG, wards: MORE_DA_NANG.slice(0, 10) } });
    expect(second.log[second.log.length - 1]).toBe(
      `list:${JSON.stringify({ page: 1, province: "48", ward: MORE_DA_NANG.slice(0, 10).map((ward) => ward.code) })}`,
    );
    expect(log).toHaveLength(4);
  });

  it("decideSearchPage_wardOnly_readsEachProvinceWardListOnce", async () => {
    const started: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { log, deps } = reads({
      catalog: { ...CATALOG, provinces: [DA_NANG, HA_NOI, DA_NANG] },
      wards: (code) => {
        started.push(code);
        return gate.then(() => ({ kind: "ok", items: CATALOG.wards[code] }));
      },
    });

    const outcome = decideSearchPage("ward=20194&ward=00004&ward=20194", deps);
    // Both lists are asked before either answers: in parallel.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toEqual(["48", "01"]);
    release();

    await expect(outcome).resolves.toMatchObject({ kind: "shown", applied: { province: DA_NANG, wards: [HAI_CHAU] } });
    expect(log.filter((entry) => entry.startsWith("wards:"))).toEqual(["wards:48", "wards:01"]);
  });

  it("decideSearchPage_wardOnly_noHeldValue_noPlaceFilter", async () => {
    const { log, deps } = reads();

    const outcome = await decideSearchPage("ward=99999&ward=88888&sort=rent-desc", deps);

    expect(log).toEqual(["provinces", "wards:48", "wards:01", `list:${JSON.stringify({ page: 1, sort: "RENT_DESC" })}`]);
    expect(outcome).toMatchObject({
      kind: "shown",
      applied: { province: null, wards: [], order: "rent-desc", page: 1 },
      provinceWards: [],
    });
  });

  it("decideSearchPage_malformedPage_redirectBeforeListRead", async () => {
    for (const page of ["abc", "51", "0", "", "007x"]) {
      const { log, deps } = reads();

      const outcome = await decideSearchPage(`ward=20242&province=48&ward=99999&sort=rent-asc&page=${page}`, deps);

      expect(outcome, page).toEqual({ kind: "redirect", href: "/rentals/long-term?province=48&ward=20242&sort=rent-asc" });
      expect(log, page).toEqual(["provinces", "wards:48"]);
    }
    // A malformed value before a valid one: the valid one applies, no redirect.
    const { deps } = reads();
    await expect(decideSearchPage("page=abc&page=2", deps)).resolves.toMatchObject({ kind: "shown", applied: { page: 2 } });
  });

  it("decideSearchPage_pastEnd_redirectToPageOneSameFilters", async () => {
    for (const list of [listOf([], { count: 25 }), listOf([])]) {
      const { log, deps } = reads({ list: async () => ({ kind: "ok", list }) });

      const outcome = await decideSearchPage("province=48&ward=20194&sort=rent-desc&page=4", deps);

      expect(outcome).toEqual({ kind: "redirect", href: "/rentals/long-term?province=48&ward=20194&sort=rent-desc" });
      expect(log).toHaveLength(3);
    }
  });

  it("decideSearchPage_pageOneCountNoCard_failed", async () => {
    const { deps } = reads({ list: async () => ({ kind: "ok", list: listOf([], { count: 4 }) }) });

    await expect(decideSearchPage("province=48", deps)).resolves.toEqual({ kind: "failed" });
  });

  it("decideSearchPage_anyReadFailsOrThrows_failed", async () => {
    const failures: Array<[string, string, Parameters<typeof reads>[0]]> = [
      ["provinces failed", "province=48", { provinces: async () => ({ kind: "failed" }) }],
      ["provinces throw", "province=48", { provinces: async () => Promise.reject(new Error("boom")) }],
      ["the province's wards failed", "province=48", { wards: () => Promise.resolve({ kind: "failed" }) }],
      ["the province's wards throw", "province=48", { wards: () => Promise.reject(new Error("boom")) }],
      [
        "one ward list of a ward-only address failed",
        "ward=20194",
        { wards: (code) => (code === "01" ? Promise.resolve({ kind: "failed" }) : undefined) },
      ],
      [
        "one ward list of a ward-only address throws",
        "ward=20194",
        { wards: (code) => (code === "01" ? Promise.reject(new Error("boom")) : undefined) },
      ],
      ["the list failed", "province=48", { list: async () => ({ kind: "failed" }) }],
      ["the list throws", "", { list: async () => Promise.reject(new Error("boom")) }],
    ];
    for (const [name, address, options] of failures) {
      const { deps } = reads(options);

      await expect(decideSearchPage(address, deps), name).resolves.toEqual({ kind: "failed" });
    }
  });

  it("decideSearchPage_emptyFilteredOrAll_empty", async () => {
    const empty = async (): Promise<PublicListingsResult> => ({ kind: "ok", list: listOf([]) });
    const { deps } = reads({ list: empty });

    await expect(decideSearchPage("province=48&ward=20194&sort=rent-asc", deps)).resolves.toEqual({
      kind: "empty",
      applied: { province: DA_NANG, wards: [HAI_CHAU], ...NO_RENT, order: "rent-asc", page: 1 },
      rentIgnored: false,
      provinces: CATALOG.provinces,
      provinceWards: CATALOG.wards["48"],
    });
    await expect(decideSearchPage("", reads({ list: empty }).deps)).resolves.toEqual({
      kind: "empty",
      applied: { province: null, wards: [], ...NO_RENT, order: "latest", page: 1 },
      rentIgnored: false,
      provinces: CATALOG.provinces,
      provinceWards: [],
    });
  });

  it("decideSearchPage_shown_listAppliedAndTotalPages", async () => {
    const cases: Array<[number, number, boolean, number]> = [
      [1, 3, false, 1],
      [2, 41, false, 3],
      [50, 1000, true, 50],
      [3, 1000, false, 50],
    ];
    for (const [page, count, countCapped, totalPages] of cases) {
      const list = listOf(cards(page === 50 ? 20 : 3), { count, countCapped, hasNext: page < totalPages });
      const { deps } = reads({ list: async () => ({ kind: "ok", list }) });

      await expect(decideSearchPage(`page=${page}`, deps)).resolves.toEqual({
        kind: "shown",
        applied: { province: null, wards: [], ...NO_RENT, order: "latest", page },
        rentIgnored: false,
        provinces: CATALOG.provinces,
        provinceWards: [],
        catalog: { provinces: CATALOG.provinces, wardsByProvince: new Map([["48", CATALOG.wards["48"]]]) },
        list,
        totalPages,
      });
    }
  });

  // listing-search E07-S9 spec 3.6 (US-3 AC-6, E-2; E07S9-D6): the rents of the address.
  it("decideSearchPage_rentFromAboveTo_droppedAndSaid", async () => {
    const { log, deps } = reads();

    const outcome = await decideSearchPage("province=48&ward=20194&rent-from=9000000&rent-to=1000000&sort=rent-desc", deps);

    expect(outcome).toMatchObject({
      kind: "shown",
      applied: { province: DA_NANG, wards: [HAI_CHAU], rentFrom: null, rentTo: null, order: "rent-desc", page: 1 },
      rentIgnored: true,
    });
    expect(log[2]).toBe(`list:${JSON.stringify({ page: 1, province: "48", ward: ["20194"], sort: "RENT_DESC" })}`);

    // The same on a page with no card.
    const none = reads({ list: async () => ({ kind: "ok", list: listOf([]) }) });
    await expect(decideSearchPage("rent-from=2&rent-to=1", none.deps)).resolves.toMatchObject({
      kind: "empty",
      applied: { rentFrom: null, rentTo: null },
      rentIgnored: true,
    });

    // Equal ends are a valid range; one end alone applies; a rent of 0 is a value.
    for (const [address, query, rentFrom, rentTo] of [
      ["rent-from=5000000&rent-to=5000000", { page: 1, rentFrom: 5_000_000, rentTo: 5_000_000 }, 5_000_000, 5_000_000],
      ["rent-to=0", { page: 1, rentTo: 0 }, null, 0],
      ["rent-from=7", { page: 1, rentFrom: 7 }, 7, null],
    ] as const) {
      const each = reads();
      const decided = await decideSearchPage(address, each.deps);
      expect(decided, address).toMatchObject({ kind: "shown", applied: { rentFrom, rentTo }, rentIgnored: false });
      expect(each.log[1], address).toBe(`list:${JSON.stringify(query)}`);
    }
  });

  it("decideSearchPage_pageRedirects_keepTheRents", async () => {
    const malformed = reads();
    await expect(decideSearchPage("province=48&rent-from=5000000&rent-to=8000000&sort=rent-asc&page=abc", malformed.deps)).resolves.toEqual({
      kind: "redirect",
      href: "/rentals/long-term?province=48&rent-from=5000000&rent-to=8000000&sort=rent-asc",
    });
    expect(malformed.log).toEqual(["provinces", "wards:48"]);

    const pastEnd = reads({ list: async () => ({ kind: "ok", list: listOf([], { count: 25 }) }) });
    await expect(decideSearchPage("rent-to=0&page=4", pastEnd.deps)).resolves.toEqual({
      kind: "redirect",
      href: "/rentals/long-term?rent-to=0",
    });
    expect(pastEnd.log).toEqual(["provinces", `list:${JSON.stringify({ page: 4, rentTo: 0 })}`]);
  });

  it("decideSearchPage_pageRedirectWithInvertedPair_pairKept", async () => {
    // A malformed page: the target keeps both values as read, leading zeros dropped, in their place of the order.
    const malformed = reads();
    const first = await decideSearchPage("province=48&rent-from=0009000000&rent-to=01000000&page=0", malformed.deps);
    expect(first).toEqual({ kind: "redirect", href: "/rentals/long-term?province=48&rent-from=9000000&rent-to=1000000" });

    // A page past the end: the list was asked without the pair, and the target keeps it.
    const pastEnd = reads({ list: async () => ({ kind: "ok", list: listOf([], { count: 25 }) }) });
    const second = await decideSearchPage("rent-from=9000000&rent-to=1000000&sort=rent-asc&page=3", pastEnd.deps);
    expect(second).toEqual({ kind: "redirect", href: "/rentals/long-term?rent-from=9000000&rent-to=1000000&sort=rent-asc" });
    expect(pastEnd.log).toEqual(["provinces", `list:${JSON.stringify({ page: 3, sort: "RENT_ASC" })}`]);

    // The target, decided in turn, is page 1 without the pair, and says so.
    for (const outcome of [first, second]) {
      if (outcome.kind !== "redirect") throw new Error("expected a redirect");
      const next = reads();
      const decided = await decideSearchPage(new URL(outcome.href, "http://site.test").search.slice(1), next.deps);
      expect(decided, outcome.href).toMatchObject({ kind: "shown", applied: { rentFrom: null, rentTo: null, page: 1 }, rentIgnored: true });
    }
  });

  // listing-search E07-S9 spec 3.8 (E07S9-D12): the ward lists of the provinces the cards name, read after the list.
  it("decideSearchPage_cardsOfUnreadProvince_wardListReadAfterTheList", async () => {
    const daNang = cards(4);
    const haNoi = cards(3).map((card) => ({ ...card, provinceName: HA_NOI.name, code: card.code.replace("TD-2", "TD-3") }));
    const { log, deps } = reads({ list: async () => ({ kind: "ok", list: listOf([...daNang, ...haNoi]) }) });

    const outcome = await decideSearchPage("", deps);

    expect(log.slice(0, 2)).toEqual(["provinces", `list:${JSON.stringify({ page: 1 })}`]);
    expect([...log.slice(2)].sort()).toEqual(["wards:01", "wards:48"]);
    expect(outcome).toMatchObject({ kind: "shown", provinceWards: [] });
    if (outcome.kind !== "shown") throw new Error("expected shown");
    expect(outcome.catalog.provinces).toEqual(CATALOG.provinces);
    expect([...outcome.catalog.wardsByProvince.entries()].sort()).toEqual([
      ["01", CATALOG.wards["01"]],
      ["48", CATALOG.wards["48"]],
    ]);

    // However many cards name one province, its list is read once.
    const many = reads({ list: async () => ({ kind: "ok", list: listOf(cards(20), { count: 40, hasNext: true }) }) });
    await decideSearchPage("", many.deps);
    expect(many.log).toEqual(["provinces", `list:${JSON.stringify({ page: 1 })}`, "wards:48"]);

    // Both lists asked before either answers: in parallel.
    const started: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const parallel = reads({
      list: async () => ({ kind: "ok", list: listOf([...daNang, ...haNoi]) }),
      wards: (code) => {
        started.push(code);
        return gate.then(() => ({ kind: "ok", items: CATALOG.wards[code] }));
      },
    });
    const pending = decideSearchPage("", parallel.deps);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...started].sort()).toEqual(["01", "48"]);
    release();
    await expect(pending).resolves.toMatchObject({ kind: "shown" });
  });

  it("decideSearchPage_cardWardListFails_failed", async () => {
    for (const wards of [() => Promise.resolve({ kind: "failed" } as const), () => Promise.reject(new Error("boom"))]) {
      const { log, deps } = reads({ wards });

      await expect(decideSearchPage("", deps)).resolves.toEqual({ kind: "failed" });
      expect(log).toEqual(["provinces", `list:${JSON.stringify({ page: 1 })}`, "wards:48"]);
    }
  });

  it("decideSearchPage_wardListAlreadyRead_noSecondRead", async () => {
    // With a province: its list was read before the list; the cards name it.
    const province = reads();
    const withProvince = await decideSearchPage("province=48", province.deps);
    expect(province.log).toEqual(["provinces", "wards:48", `list:${JSON.stringify({ page: 1, province: "48" })}`]);
    if (withProvince.kind !== "shown") throw new Error("expected shown");
    expect([...withProvince.catalog.wardsByProvince.keys()]).toEqual(["48"]);

    // With a ward-only address, which read every list: no read after the list.
    const haNoi = cards(2).map((card) => ({ ...card, provinceName: HA_NOI.name }));
    const wardOnly = reads({ list: async () => ({ kind: "ok", list: listOf([...cards(2), ...haNoi]) }) });
    const decided = await decideSearchPage("ward=20194", wardOnly.deps);
    expect(wardOnly.log).toEqual([
      "provinces",
      "wards:48",
      "wards:01",
      `list:${JSON.stringify({ page: 1, province: "48", ward: ["20194"] })}`,
    ]);
    if (decided.kind !== "shown") throw new Error("expected shown");
    expect([...decided.catalog.wardsByProvince.keys()].sort()).toEqual(["01", "48"]);
  });

  it("decideSearchPage_cardProvinceNotInCatalog_noReadNoFailure", async () => {
    const elsewhere = cards(2).map((card) => ({ ...card, provinceName: "Huế" }));
    const placeless = cards(1).map((card) => ({ ...card, provinceName: null, wardName: null, wardType: null }));
    const { log, deps } = reads({ list: async () => ({ kind: "ok", list: listOf([...elsewhere, ...placeless]) }) });

    const outcome = await decideSearchPage("", deps);

    expect(log).toEqual(["provinces", `list:${JSON.stringify({ page: 1 })}`]);
    expect(outcome).toMatchObject({ kind: "shown", catalog: { provinces: CATALOG.provinces } });
    if (outcome.kind !== "shown") throw new Error("expected shown");
    expect(outcome.catalog.wardsByProvince.size).toBe(0);
  });

  it("decideSearchPage_manyWardValues_eachListWalkedOnce", async () => {
    // The work on the catalog does not grow with the address: 300 more values, held by no list, read no entry again.
    const unknown = Array.from({ length: 300 }, (_, index) => `9${String(index).padStart(4, "0")}`);
    const more = (key: string) => unknown.map((code) => `${key}=${code}`);
    /** The decision of an address over a catalog that counts each read of an entry's `code`. */
    const decided = async (address: string[]) => {
      const codeReads = { provinces: 0, wards: 0 };
      const counting = <T extends { code: string }>(items: T[], of: keyof typeof codeReads): T[] =>
        items.map((item) =>
          Object.defineProperty({ ...item }, "code", { enumerable: true, get: () => ((codeReads[of] += 1), item.code) }),
        );
      const { deps } = reads({
        catalog: {
          provinces: counting(CATALOG.provinces, "provinces"),
          wards: { "48": counting(CATALOG.wards["48"], "wards"), "01": counting(CATALOG.wards["01"], "wards") },
        },
      });
      const outcome = await decideSearchPage(address.join("&"), deps);
      const made = { ...codeReads };
      if (outcome.kind !== "shown") throw new Error(`Not shown: ${outcome.kind}`);
      return { made, applied: outcome.applied };
    };

    const pairs: Array<[string[], string[]]> = [
      [
        ["province=48", "ward=20194", "ward=20242", "ward=20194"],
        ["province=48", "ward=20194", ...more("ward"), "ward=20242", "ward=20194"],
      ],
      [
        ["ward=00004", "ward=00001"],
        ["ward=00004", ...more("ward"), "ward=00001"],
      ],
      [["province=48"], [...more("province"), "province=48"]],
    ];
    for (const [short, long] of pairs) {
      const [few, many] = [await decided(short), await decided(long)];

      expect(many.made, short.join("&")).toEqual(few.made);
      expect(many.applied, short.join("&")).toEqual(few.applied);
    }
  });
});

// One load for a redirect and a failure (spec 3.3; E07S8-D26): the head is rendered a second time after them, in the same
// request. The request is known by an object of its own; here a plain one.
describe("loadOncePerRequest", () => {
  const redirectTo = (href: string): SearchPageOutcome => ({ kind: "redirect", href });
  const applied = { province: null, wards: [], ...NO_RENT, order: "latest", page: 1 } as const;
  const empty = (): SearchPageOutcome => ({
    kind: "empty",
    applied: { ...applied, wards: [] },
    rentIgnored: false,
    provinces: [DA_NANG],
    provinceWards: [],
  });
  const shown = (count: number): SearchPageOutcome => ({
    kind: "shown",
    applied: { ...applied, wards: [] },
    rentIgnored: false,
    provinces: [DA_NANG],
    provinceWards: [],
    catalog: { provinces: [DA_NANG], wardsByProvince: new Map() },
    list: listOf(cards(3), { count }),
    totalPages: 1,
  });

  it("loadOncePerRequest_redirectOrFailed_nextLoadReadsNothing", async () => {
    for (const outcome of [redirectTo("/rentals/long-term?province=48"), { kind: "failed" } satisfies SearchPageOutcome]) {
      const request = {};
      const load = vi.fn(async (): Promise<SearchPageOutcome> => outcome);

      await expect(loadOncePerRequest(request, "province=48&page=abc", load), outcome.kind).resolves.toEqual(outcome);
      await expect(loadOncePerRequest(request, "province=48&page=abc", load), outcome.kind).resolves.toEqual(outcome);

      expect(load, outcome.kind).toHaveBeenCalledTimes(1);
    }
  });

  it("loadOncePerRequest_shownOrEmpty_notKept", async () => {
    for (const [first, second] of [
      [shown(3), shown(4)],
      [empty(), shown(4)],
    ]) {
      const request = {};
      const load = vi.fn<() => Promise<SearchPageOutcome>>().mockResolvedValueOnce(first).mockResolvedValueOnce(second);

      await expect(loadOncePerRequest(request, "", load), first.kind).resolves.toBe(first);
      await expect(loadOncePerRequest(request, "", load), first.kind).resolves.toBe(second);

      expect(load, first.kind).toHaveBeenCalledTimes(2);
    }

    // A running load is not kept: two started before either settles both read.
    const request = {};
    const load = vi.fn(async (): Promise<SearchPageOutcome> => ({ kind: "failed" }));
    await Promise.all([loadOncePerRequest(request, "", load), loadOncePerRequest(request, "", load)]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("loadOncePerRequest_otherRequestOrQuery_loadsAgain", async () => {
    const [requestA, requestB] = [{}, {}];
    const loadOf = (href: string) => vi.fn(async () => redirectTo(href));
    const [first, otherRequest, otherQuery, again] = [loadOf("/a"), loadOf("/b"), loadOf("/c"), loadOf("/d")];

    await expect(loadOncePerRequest(requestA, "page=abc", first)).resolves.toEqual(redirectTo("/a"));
    await expect(loadOncePerRequest(requestB, "page=abc", otherRequest)).resolves.toEqual(redirectTo("/b"));
    await expect(loadOncePerRequest(requestA, "page=0", otherQuery)).resolves.toEqual(redirectTo("/c"));
    expect(otherRequest).toHaveBeenCalledTimes(1);
    expect(otherQuery).toHaveBeenCalledTimes(1);

    await expect(loadOncePerRequest(requestA, "page=abc", again)).resolves.toEqual(redirectTo("/a"));
    expect(again).not.toHaveBeenCalled();
  });
});
