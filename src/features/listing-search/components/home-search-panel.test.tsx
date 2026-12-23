import { beforeEach, describe, expect, it, vi } from "vitest";

// The edges are replaced: the web switch, Next's request wait and the server catalog reads.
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
vi.mock("../services/place-catalog-api", () => ({ readProvinces: vi.fn(), readProvinceWards: vi.fn() }));

import { connection } from "next/server";
import type { ReactElement } from "react";

import { DA_NANG, HAI_CHAU, HA_NOI, SON_TRA } from "../lib/search-place.test-support";
import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import type { CatalogResult, PublicProvince, PublicWard } from "../types";

import { HomeSearchForm } from "./home-search-form";
import { HomeSearchPanel } from "./home-search-panel";

// The home form's server part (listing-search E07-S8 spec 3.6; US-10 AC-4, BR-12, E-25, E-26; E07S8-D14; S8-AC-29,
// AC-32, AC-34): nothing and no read with the switch off; after the request is waited for, the province list; nothing
// when it fails or is empty; one province chosen with its wards read here (nothing when they fail or are none);
// several provinces without a choice.
type Panel = ReactElement<{ provinces: PublicProvince[]; chosen: { province: string; wards: PublicWard[] } | null }> | null;

const failed = { kind: "failed" } as const;
const ok = <T,>(items: T[]): CatalogResult<T> => ({ kind: "ok", items });

async function panel(): Promise<Panel> {
  return (await HomeSearchPanel()) as Panel;
}

describe("HomeSearchPanel", () => {
  beforeEach(() => {
    flag.enabled = true;
    calls.length = 0;
    vi.mocked(connection).mockClear();
    vi.mocked(readProvinces).mockReset();
    vi.mocked(readProvinceWards).mockReset();
    vi.mocked(readProvinces).mockImplementation(async () => {
      calls.push("provinces");
      return ok([DA_NANG, HA_NOI]);
    });
  });

  it("homeSearchPanel_switchOff_nothingNoRead", async () => {
    flag.enabled = false;

    expect(await panel()).toBeNull();
    expect(connection).not.toHaveBeenCalled();
    expect(readProvinces).not.toHaveBeenCalled();
    expect(readProvinceWards).not.toHaveBeenCalled();
  });

  it("homeSearchPanel_catalogFailedOrEmpty_nothing", async () => {
    for (const answer of [failed, ok<PublicProvince>([])]) {
      vi.mocked(readProvinces).mockResolvedValueOnce(answer);
      expect(await panel()).toBeNull();
    }
    expect(readProvinces).toHaveBeenCalledTimes(2);
    expect(readProvinceWards).not.toHaveBeenCalled();
  });

  it("homeSearchPanel_oneProvince_chosenWithItsWards", async () => {
    vi.mocked(readProvinces).mockImplementation(async () => {
      calls.push("provinces");
      return ok([DA_NANG]);
    });
    vi.mocked(readProvinceWards).mockResolvedValue(ok([SON_TRA, HAI_CHAU]));

    const element = await panel();

    expect(element?.type).toBe(HomeSearchForm);
    expect(element?.props).toEqual({ provinces: [DA_NANG], chosen: { province: "48", wards: [SON_TRA, HAI_CHAU] } });
    expect(vi.mocked(readProvinceWards).mock.calls).toEqual([["48"]]);
    // The request is waited for before any read, so the prerendered shell holds the reserved box, not the form.
    expect(calls).toEqual(["connection", "provinces"]);
  });

  it("homeSearchPanel_oneProvinceWardsFailOrEmpty_nothing", async () => {
    vi.mocked(readProvinces).mockResolvedValue(ok([DA_NANG]));
    for (const answer of [failed, ok<PublicWard>([])]) {
      vi.mocked(readProvinceWards).mockResolvedValueOnce(answer);
      expect(await panel()).toBeNull();
    }
    expect(vi.mocked(readProvinceWards).mock.calls).toEqual([["48"], ["48"]]);
  });

  it("homeSearchPanel_severalProvinces_noChoice", async () => {
    const element = await panel();

    expect(element?.type).toBe(HomeSearchForm);
    expect(element?.props).toEqual({ provinces: [DA_NANG, HA_NOI], chosen: null });
    expect(readProvinceWards).not.toHaveBeenCalled();
    expect(calls).toEqual(["connection", "provinces"]);
  });
});
