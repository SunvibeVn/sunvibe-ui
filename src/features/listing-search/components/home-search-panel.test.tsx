import { beforeEach, describe, expect, it, vi } from "vitest";

// The edges are replaced: the web switch, Next's request wait, the server translator (the vi messages), the server
// catalog reads and the list read of the home page's one load (listing-search E07-S9 spec 3.5).
const { flag, calls } = vi.hoisted(() => ({ flag: { enabled: true }, calls: [] as string[] }));

vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));
vi.mock("next/server", () => ({
  connection: vi.fn(async () => {
    calls.push("connection");
  }),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: async (namespace: "ListingSearch") => createTranslator({ locale: "vi", messages, namespace }),
  };
});
vi.mock("../services/place-catalog-api", () => ({ readProvinces: vi.fn(), readProvinceWards: vi.fn() }));
vi.mock("../services/public-listings-api", () => ({ readPublicListingSearch: vi.fn() }));

import { connection } from "next/server";
import type { ReactElement } from "react";

import type { HomeAreaGroup } from "../lib/home-area-model";
import type { HomeSearch } from "../lib/home-search-state";
import { DA_NANG, HAI_CHAU, HA_NOI, SON_TRA } from "../lib/search-place.test-support";
import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import { readPublicListingSearch } from "../services/public-listings-api";
import type { CatalogResult, PublicListingsResult, PublicProvince, PublicWard } from "../types";

import { HomeSearchForm } from "./home-search-form";
import { HomeSearchPanel } from "./home-search-panel";

// The home form's server part (listing-search E07-S8 spec 3.6, as E07-S9 spec 3.2 and 3.5 change it; US-10 AC-4, BR-12,
// BR-14, BR-20; E07S9-D9): nothing and no read with the switch off; after the request is waited for, the catalog of the
// home page's one load; nothing when it is not read (a failed or empty province list, a failed ward list, no ward at
// all); else the form with the options of "Khu vực" and the applied values. It never waits for the list.
type Panel = ReactElement<{ areas: HomeAreaGroup[]; applied: HomeSearch }> | null;

const failed = { kind: "failed" } as const;
const ok = <T,>(items: T[]): CatalogResult<T> => ({ kind: "ok", items });

let queryRead = false;

/** The page's search parameters, noting when the panel awaits them. */
function tracked(query: Record<string, string | string[] | undefined>): Promise<Record<string, string | string[] | undefined>> {
  const answer = Promise.resolve(query);
  return {
    then: (...args: Parameters<typeof answer.then>) => ((queryRead = true), calls.push("searchParams"), answer.then(...args)),
  } as unknown as Promise<Record<string, string | string[] | undefined>>;
}

async function panel(query: Record<string, string | string[] | undefined> = {}): Promise<Panel> {
  return (await HomeSearchPanel({ searchParams: tracked(query) })) as Panel;
}

describe("HomeSearchPanel", () => {
  beforeEach(() => {
    flag.enabled = true;
    queryRead = false;
    calls.length = 0;
    vi.mocked(connection).mockClear();
    vi.mocked(readProvinces).mockReset();
    vi.mocked(readProvinceWards).mockReset();
    vi.mocked(readPublicListingSearch).mockReset();
    vi.mocked(readProvinces).mockImplementation(async () => {
      calls.push("provinces");
      return ok([DA_NANG]);
    });
    vi.mocked(readProvinceWards).mockImplementation(async (code) => {
      calls.push(`wards:${code}`);
      return ok(code === "48" ? [HAI_CHAU, SON_TRA] : []);
    });
  });

  it("homeSearchPanel_switchOff_nothingNoRead", async () => {
    flag.enabled = false;

    expect(await panel()).toBeNull();
    expect(connection).not.toHaveBeenCalled();
    expect(readProvinces).not.toHaveBeenCalled();
    expect(readProvinceWards).not.toHaveBeenCalled();
    // The address is not even waited for.
    expect(queryRead).toBe(false);
  });

  it("homeSearchPanel_catalogFailedOrEmpty_nothing", async () => {
    // A failed or empty province list: no ward list is read.
    for (const answer of [failed, ok<PublicProvince>([])]) {
      vi.mocked(readProvinces).mockResolvedValueOnce(answer);
      expect(await panel()).toBeNull();
    }
    expect(readProvinces).toHaveBeenCalledTimes(2);
    expect(readProvinceWards).not.toHaveBeenCalled();

    // A failed ward list, or a catalog without any ward.
    for (const answer of [failed, ok<PublicWard>([])]) {
      vi.mocked(readProvinceWards).mockResolvedValueOnce(answer);
      expect(await panel()).toBeNull();
    }
    expect(vi.mocked(readProvinceWards).mock.calls).toEqual([["48"], ["48"]]);
  });

  it("homeSearchPanel_anyWardListFails_nothing", async () => {
    vi.mocked(readProvinces).mockResolvedValue(ok([DA_NANG, HA_NOI]));
    // One of the two ward lists fails, or its read throws: the catalog is not read, so no form.
    vi.mocked(readProvinceWards).mockImplementation(async (code) => (code === "01" ? failed : ok([HAI_CHAU])));
    expect(await panel()).toBeNull();
    vi.mocked(readProvinceWards).mockImplementation(async (code) => {
      if (code === "48") throw new Error("connection reset");
      return ok([HAI_CHAU]);
    });
    expect(await panel()).toBeNull();
  });

  it("homeSearchPanel_catalogRead_formWithAreasAndApplied", async () => {
    const element = await panel({ ward: ["99999", "20242"], "rent-from": "5000000", "rent-to": "7999999", sort: "rent-desc", page: "3", type: "x" });

    expect(element?.type).toBe(HomeSearchForm);
    expect(element?.props).toEqual({
      areas: [
        {
          label: null,
          options: [
            { value: "ward:20194", label: "Phường Hải Châu" },
            { value: "ward:20242", label: "Phường Sơn Trà" },
          ],
        },
      ],
      // The first ward the box offers; the range the two rents make; the order and the page as read.
      applied: { area: { kind: "ward", code: "20242", provinceCode: "48" }, range: "range2", order: "rent-desc", page: 3 },
    });
    // The request is waited for before any read, so the prerendered shell holds the reserved box, not the form.
    expect(calls).toEqual(["searchParams", "provinces", "wards:48"]);
  });

  it("homeSearchPanel_listFails_formStays", async () => {
    // The list read fails, or has no answer: the form shows all the same, since it never waits for the list.
    const answers: Promise<PublicListingsResult>[] = [Promise.resolve({ kind: "failed" }), new Promise<never>(() => {})];
    for (const answer of answers) {
      vi.mocked(readPublicListingSearch).mockReturnValue(answer);
      const element = await panel();
      expect(element?.type).toBe(HomeSearchForm);
    }
  });
});
