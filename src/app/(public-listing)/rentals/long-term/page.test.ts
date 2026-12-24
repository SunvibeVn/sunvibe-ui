import { readdirSync, readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

// The route's exports only, nothing rendered (listing-search E07-S8 spec 3.3, 3.5, 6.1; E07S8-D4, D5, P10). The edges
// are replaced: the web switch, Next's answers, the server translator (the vi messages) and the feature's loader and
// page body; the address and metadata helpers are the feature's own.
const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));

vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("notFound called");
  }),
  redirect: vi.fn(() => {
    throw new Error("redirect called");
  }),
  permanentRedirect: vi.fn(() => {
    throw new Error("permanentRedirect called");
  }),
  useRouter: vi.fn(),
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: async (namespace: "ListingSearch") => createTranslator({ locale: "vi", messages, namespace }),
  };
});
vi.mock("@/features/listing-search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/listing-search")>()),
  loadSearchPage: vi.fn(),
  SearchPageSection: vi.fn(),
}));

import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { ReactElement } from "react";

import { SearchPageSection, loadSearchPage } from "@/features/listing-search";
import { SearchFilterForm, SearchSortForm, SearchTargetProvider } from "@/features/listing-search/client";

import SearchPage, { generateMetadata, instant } from "./page";

type Query = Record<string, string | string[] | undefined>;
type Outcome = Awaited<ReturnType<typeof loadSearchPage>>;

let queryRead = false;

/** The page's search parameters, noting when the page or its metadata awaits them. */
function tracked(query: Query): Promise<Query> {
  const answer = Promise.resolve(query);
  return {
    then: (...args: Parameters<typeof answer.then>) => ((queryRead = true), answer.then(...args)),
  } as unknown as Promise<Query>;
}

const QUERY: Query = { province: "48", ward: ["20242", "20194"], sort: "rent-asc", page: "2", x: "1" };
const QUERY_TEXT = "province=48&ward=20242&ward=20194&sort=rent-asc&page=2&x=1";

function props(query: Query = QUERY): PageProps<"/rentals/long-term"> {
  return { params: Promise.resolve({}), searchParams: tracked(query) };
}

const DA_NANG = { code: "48", name: "Đà Nẵng" };
const HAI_CHAU = { code: "20194", name: "Hải Châu", type: "WARD" as const };
const APPLIED = { province: DA_NANG, wards: [HAI_CHAU], rentFrom: null, rentTo: null, order: "rent-asc" as const, page: 2 };
const SHOWN: Outcome = {
  kind: "shown",
  applied: APPLIED,
  rentIgnored: false,
  provinces: [DA_NANG],
  provinceWards: [HAI_CHAU],
  catalog: { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU]]]) },
  list: { cards: [], count: 25, countCapped: false, hasNext: false },
  totalPages: 2,
};
const EMPTY: Outcome = {
  kind: "empty",
  applied: { ...APPLIED, page: 1 },
  rentIgnored: false,
  provinces: [DA_NANG],
  provinceWards: [HAI_CHAU],
};

describe("the long-term rental search route", () => {
  beforeEach(() => {
    flag.enabled = true;
    queryRead = false;
    vi.mocked(notFound).mockClear();
    vi.mocked(redirect).mockClear();
    vi.mocked(permanentRedirect).mockClear();
    vi.mocked(loadSearchPage).mockReset();
  });

  it("searchPage_readsTheDetailSwitch", async () => {
    // The page reads the listing pages' switch (`publicEnv.listingPublicReadEnabled`), before anything of the request.
    const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(source).toContain("publicEnv.listingPublicReadEnabled");

    flag.enabled = false;
    await expect(SearchPage(props())).rejects.toThrow("notFound called");

    expect(queryRead).toBe(false);
    expect(loadSearchPage).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("searchPage_outcomes_redirectThrowOrSection", async () => {
    // A redirect outcome: the move to its address (`redirect` without a type); in a browser a 200, then page 1.
    vi.mocked(loadSearchPage).mockResolvedValue({ kind: "redirect", href: "/rentals/long-term?province=48" });
    await expect(SearchPage(props())).rejects.toThrow("redirect called");
    expect(vi.mocked(redirect).mock.calls).toEqual([["/rentals/long-term?province=48"]]);
    expect(vi.mocked(loadSearchPage).mock.calls).toEqual([[QUERY_TEXT]]);
    expect(queryRead).toBe(true);

    // A failed read: an error with a fixed message, for the route's error page (a 200 with `noindex`); nothing of the
    // query.
    vi.mocked(loadSearchPage).mockResolvedValue({ kind: "failed" });
    const failureOf = (query: Query) => SearchPage(props(query)).then(() => null, (error: unknown) => error);
    const failure = await failureOf(QUERY);
    expect(failure).toBeInstanceOf(Error);
    const message = (failure as Error).message;
    expect(message).not.toMatch(/48|20194|20242|rent-asc|x=1|redirect called|notFound called/);
    expect(((await failureOf({ province: "01", sort: "rent-desc" })) as Error).message).toBe(message);

    // The switch read off by the loader (it reads it too): the not-found answer.
    vi.mocked(loadSearchPage).mockResolvedValue({ kind: "off" });
    await expect(SearchPage(props())).rejects.toThrow("notFound called");

    // A list answer, with cards or none: the page body with the outcome as it came, and the two client forms and the
    // provider of the search they build on from the feature's client entry.
    for (const outcome of [SHOWN, EMPTY]) {
      vi.mocked(loadSearchPage).mockResolvedValue(outcome);
      const page = (await SearchPage(props())) as ReactElement<{ outcome: Outcome; forms: unknown }>;
      expect(page.type).toBe(SearchPageSection);
      expect(page.props.outcome).toBe(outcome);
      expect(page.props.forms).toEqual({ Filter: SearchFilterForm, Sort: SearchSortForm, Target: SearchTargetProvider });
    }
    expect(vi.mocked(redirect).mock.calls).toHaveLength(1);
    expect(permanentRedirect).not.toHaveBeenCalled();
  });

  it("searchPage_instantFalse", () => {
    expect(instant).toBe(false);
    // No loading file in the search routes: it would show first, and the reader would not get one answer
    // (public-read.mdc).
    const files = readdirSync(new URL("..", import.meta.url), { recursive: true, encoding: "utf8" }).map((file) =>
      file.replaceAll("\\", "/"),
    );
    expect(files).toContain("long-term/page.tsx");
    expect(files.filter((file) => /(^|\/)loading\.(tsx|ts|jsx|js)$/.test(file))).toEqual([]);
  });

  it("searchPage_metadata_sameLoadNeverThrows", async () => {
    // Shown: the same load as the page (one opening, one cache key), then the head of spec 3.5.
    vi.mocked(loadSearchPage).mockResolvedValue(SHOWN);
    await expect(generateMetadata(props())).resolves.toEqual({
      title: { absolute: "Tin cho thuê tại Phường Hải Châu, Đà Nẵng | 43space" },
      alternates: { canonical: "/rentals/long-term?province=48&ward=20194&sort=rent-asc&page=2" },
      robots: { index: false, follow: true },
    });
    await SearchPage(props());
    expect(vi.mocked(loadSearchPage).mock.calls).toEqual([[QUERY_TEXT], [QUERY_TEXT]]);

    // A redirect or a failure: only noindex; the metadata never redirects, throws or answers not-found.
    for (const outcome of [{ kind: "redirect", href: "/rentals/long-term" }, { kind: "failed" }] as Outcome[]) {
      vi.mocked(loadSearchPage).mockResolvedValue(outcome);
      await expect(generateMetadata(props())).resolves.toEqual({ robots: { index: false } });
    }
    expect(redirect).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();

    // The switch off: the not-found title, before the query is read and without a load.
    flag.enabled = false;
    queryRead = false;
    vi.mocked(loadSearchPage).mockClear();
    await expect(generateMetadata(props())).resolves.toEqual({ title: "Không tìm thấy tin đăng" });
    expect(queryRead).toBe(false);
    expect(loadSearchPage).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });
});
