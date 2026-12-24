import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ListingDetailTranslate } from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

import type { ListingSearchTranslate, PublicProvince, PublicWard } from "../types";

import { cards, listOf } from "./public-listing-card.test-support";
import { searchMetadata } from "./search-metadata-model";
import type { AppliedSearch, SearchPageOutcome } from "./search-page-flow";

// The head of a search page (listing-search E07-S8 spec 3.5; E07S8-D6; S8-AC-12): the absolute title "<h1> | 43space",
// the canonical address and `noindex, follow` until E07-S9; no description, Open Graph or structured data. The
// metadata never throws or redirects: the page redirects or throws.
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });
const s: ListingSearchTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingSearch" });

const DA_NANG: PublicProvince = { code: "48", name: "Đà Nẵng" };
const HAI_CHAU: PublicWard = { code: "20194", name: "Hải Châu", type: "WARD" };
const SON_TRA: PublicWard = { code: "20242", name: "Sơn Trà", type: "WARD" };

const NO_RENT = { rentFrom: null, rentTo: null } as const;

function shown(applied: AppliedSearch, rentIgnored = false): SearchPageOutcome {
  return {
    kind: "shown",
    applied,
    rentIgnored,
    provinces: [DA_NANG],
    provinceWards: [HAI_CHAU, SON_TRA],
    catalog: { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU, SON_TRA]]]) },
    list: listOf(cards(3)),
    totalPages: 4,
  };
}

describe("searchMetadata", () => {
  it("searchMetadata_shown_absoluteTitleCanonicalNoindexFollow", () => {
    expect(searchMetadata(shown({ province: null, wards: [], ...NO_RENT, order: "latest", page: 1 }), s, t)).toEqual({
      title: { absolute: "Tin cho thuê | 43space" },
      alternates: { canonical: "/rentals/long-term" },
      robots: { index: false, follow: true },
    });
    expect(searchMetadata(shown({ province: DA_NANG, wards: [HAI_CHAU], ...NO_RENT, order: "rent-asc", page: 3 }), s, t)).toEqual({
      title: { absolute: "Tin cho thuê tại Phường Hải Châu, Đà Nẵng | 43space" },
      alternates: { canonical: "/rentals/long-term?province=48&ward=20194&sort=rent-asc&page=3" },
      robots: { index: false, follow: true },
    });
    const empty: SearchPageOutcome = {
      kind: "empty",
      applied: { province: DA_NANG, wards: [SON_TRA, HAI_CHAU], ...NO_RENT, order: "latest", page: 1 },
      rentIgnored: false,
      provinces: [DA_NANG],
      provinceWards: [HAI_CHAU, SON_TRA],
    };
    expect(searchMetadata(empty, s, t)).toEqual({
      title: { absolute: "Tin cho thuê | 43space" },
      alternates: { canonical: "/rentals/long-term?province=48&ward=20194&ward=20242" },
      robots: { index: false, follow: true },
    });
    const provinceOnly = searchMetadata(shown({ province: DA_NANG, wards: [], ...NO_RENT, order: "latest", page: 1 }), s, t);
    expect(provinceOnly.title).toEqual({ absolute: "Tin cho thuê tại Đà Nẵng | 43space" });
    for (const key of ["description", "openGraph", "twitter", "other"]) expect(provinceOnly).not.toHaveProperty(key);
  });

  // listing-search E07-S9 spec 3.6, 3.7 point 5: the rents in the canonical address, the main title with any rent, and an
  // inverted pair (dropped by the decision, so no rent is applied) declares the address without it.
  it("searchMetadata_rents_canonicalWithRentsMainTitle", () => {
    const withRent = searchMetadata(
      shown({ province: DA_NANG, wards: [HAI_CHAU], rentFrom: 5_000_000, rentTo: 8_000_000, order: "rent-asc", page: 2 }),
      s,
      t,
    );
    expect(withRent).toEqual({
      title: { absolute: "Tin cho thuê | 43space" },
      alternates: { canonical: "/rentals/long-term?province=48&ward=20194&rent-from=5000000&rent-to=8000000&sort=rent-asc&page=2" },
      robots: { index: false, follow: true },
    });
    const zero = searchMetadata(shown({ province: null, wards: [], rentFrom: 0, rentTo: null, order: "latest", page: 1 }), s, t);
    expect(zero.alternates).toEqual({ canonical: "/rentals/long-term?rent-from=0" });
    const inverted = searchMetadata(shown({ province: DA_NANG, wards: [], ...NO_RENT, order: "latest", page: 1 }, true), s, t);
    expect(inverted).toEqual({
      title: { absolute: "Tin cho thuê tại Đà Nẵng | 43space" },
      alternates: { canonical: "/rentals/long-term?province=48" },
      robots: { index: false, follow: true },
    });
  });

  it("searchMetadata_offRedirectFailed_titleOrNoindexOnly", () => {
    expect(searchMetadata({ kind: "off" }, s, t)).toEqual({ title: "Không tìm thấy tin đăng" });
    expect(searchMetadata({ kind: "redirect", href: "/rentals/long-term" }, s, t)).toEqual({ robots: { index: false } });
    expect(searchMetadata({ kind: "failed" }, s, t)).toEqual({ robots: { index: false } });
  });
});
