import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The edges are replaced: the web switch, the request's headers, the server translator (the vi messages), the list read
// and the two catalog reads of the home page's one load (listing-search E07-S9 spec 3.5).
const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));

vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-real-ip": "203.0.113.7" })) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: async (namespace: "ListingSearch") => createTranslator({ locale: "vi", messages, namespace }),
  };
});
vi.mock("../services/public-listings-api", () => ({ readPublicListingSearch: vi.fn() }));
vi.mock("../services/place-catalog-api", () => ({ readProvinces: vi.fn(), readProvinceWards: vi.fn() }));
// next/link as it is, with the props of each link recorded, so a test can read `prefetch` (E07S13-D4).
const { linkProps } = vi.hoisted(() => ({ linkProps: [] as Record<string, unknown>[] }));
vi.mock("next/link", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/link")>();
  const { createElement } = await import("react");
  function RecordedLink(props: Record<string, unknown>) {
    linkProps.push(props);
    return createElement(actual.default, props as unknown as Parameters<typeof actual.default>[0]);
  }
  return { ...actual, default: RecordedLink };
});

import { PUBLIC_LISTING_CARD, cards, listOf } from "../lib/public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, HOA_VANG, SON_TRA } from "../lib/search-place.test-support";
import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import { readPublicListingSearch } from "../services/public-listings-api";
import type { PublicListingCard, PublicListingsResult } from "../types";

import { HomeListingsList } from "./home-listings-list";

// The home list inside its section (listing-search E07-S13 spec E07S13-D2, D4, section 5; AC-1, AC-3, AC-5, AC-6, AC-8,
// AC-9): one read of the page the address gives, then one of the states, each sentence the whole text of one element.
type Query = Record<string, string | string[] | undefined>;

const ORDER = "Xếp theo: Ngày xác nhận gần nhất";
const EMPTY = "Hiện chưa có tin cho thuê nào.";
const FAILED = "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.";
const PAST_END = "Trang này không còn tin.";
const CAP_NOTE = "Chỉ xem được 1.000 tin đầu ở đây.";

const ok = (list: ReturnType<typeof listOf>): PublicListingsResult => ({ kind: "ok", list });

async function show(query: Query, result: PublicListingsResult) {
  vi.mocked(readPublicListingSearch).mockResolvedValue(result);
  return render(await HomeListingsList({ searchParams: Promise.resolve(query) }));
}

/** The element whose own text is `text`, checked to hold that text and nothing more (E07S13-P15). */
function exact(text: string): HTMLElement {
  const element = screen.getByText(text);
  expect(element.textContent?.trim(), text).toBe(text);
  return element;
}

function before(first: Node, second: Node): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** Every address a link of the block may open (AC-9), besides the retry address of the request. */
const ALLOWED = [
  /^\/properties\/([a-z0-9]+(-[a-z0-9]+)*-)?td-[2-9a-hj-np-z]{4}-[2-9a-hj-np-z]{4}$/,
  /^\/#home-listings$/,
  /^\/\?page=([2-9]|[1-4][0-9]|50)#home-listings$/,
  /^\/rentals\/long-term$/,
];

const SEE_ALL = "Xem tất cả và lọc tin";

/** How many times `text` occurs in the rendered block. */
function occurrences(container: HTMLElement, text: string): number {
  return (container.textContent ?? "").split(text).length - 1;
}

describe("HomeListingsList", () => {
  beforeEach(() => {
    flag.enabled = true;
    vi.mocked(readPublicListingSearch).mockReset();
    // The one province of every database today, with its wards (spec 7.8).
    vi.mocked(readProvinces).mockReset().mockResolvedValue({ kind: "ok", items: [DA_NANG] });
    vi.mocked(readProvinceWards).mockReset().mockResolvedValue({ kind: "ok", items: [HAI_CHAU, SON_TRA, HOA_VANG] });
  });

  it("homeListingsList_shown_countGridPagerCapInOrder", async () => {
    const { container } = await show({ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true })));

    const count = exact(`Hơn 1.000 tin · ${ORDER}`);
    expect(count.tagName).toBe("P");
    const grid = container.querySelector("ul");
    expect(grid?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(grid?.className).toContain("grid-cols-1");
    expect(grid?.className).toContain("tablet:grid-cols-3");
    expect(grid?.className).toContain("tablet:max-compact:grid-cols-2");
    const pager = screen.getByRole("navigation", { name: "Các trang tin cho thuê" });
    const cap = exact(CAP_NOTE);
    expect(before(count, grid as Node) && before(grid as Node, pager) && before(pager, cap)).toBe(true);
    expect(screen.queryByText("Trang sau")).toBeNull();
    expect(screen.getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe("/?page=49#home-listings");
    exact("Trang 50/50");
    expect(container.querySelector("[aria-disabled]")).toBeNull();
    expect(vi.mocked(readPublicListingSearch).mock.calls).toEqual([[{ page: 50 }, expect.any(Headers)]]);
  });

  it("homeListingsList_countLines_bothForms", async () => {
    const first = await show({}, ok(listOf(cards(20), { count: 142, hasNext: true })));
    exact(`142 tin · ${ORDER}`);
    expect(first.container.querySelector("ul")?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    first.unmount();

    const capped = await show({}, ok(listOf(cards(20), { count: 1000, countCapped: true, hasNext: true })));
    exact(`Hơn 1.000 tin · ${ORDER}`);
    expect(capped.container.querySelector("ul")?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    capped.unmount();

    await show({}, ok(listOf(cards(3), { count: 1000 })));
    exact(`1.000 tin · ${ORDER}`);
  });

  it("homeListingsList_pageOne_noPreviousEnd", async () => {
    const { container } = await show({ page: ["abc", "x"] }, ok(listOf(cards(20), { count: 57, hasNext: true })));

    expect(screen.queryByText("Trang trước")).toBeNull();
    expect(screen.getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe("/?page=2#home-listings");
    exact("Trang 1/3");
    expect(container.querySelector("[aria-disabled]")).toBeNull();
    expect(vi.mocked(readPublicListingSearch).mock.calls[0][0]).toEqual({ page: 1 });
  });

  it("homeListingsList_empty_emptySentence", async () => {
    for (const page of ["1", "7"]) {
      const { container, unmount } = await show({ page }, ok(listOf([])));

      exact(EMPTY);
      expect(container.querySelector("ul, li, nav, a")).toBeNull();
      expect(container.textContent).not.toContain(ORDER);
      expect(container.textContent).not.toContain(FAILED);
      unmount();
    }
  });

  it("homeListingsList_pastEnd_sentenceAndFirstPageLink", async () => {
    const { container } = await show({ page: "3" }, ok(listOf([], { count: 25 })));

    const count = exact(`25 tin · ${ORDER}`);
    const sentence = exact(PAST_END);
    const link = screen.getByRole("link", { name: "Về trang đầu" });
    expect(link.getAttribute("href")).toBe("/#home-listings");
    expect(link.textContent?.trim()).toBe("Về trang đầu");
    expect(before(count, sentence) && before(sentence, link)).toBe(true);
    expect(container.querySelector("ul, li, nav")).toBeNull();
    expect(container.querySelectorAll("a")).toHaveLength(1);
  });

  it("homeListingsList_failed_failureAndRetryAnchor", async () => {
    const query = { type: "APARTMENT", page: ["2", "x"], q: "a#b" };
    const { container } = await show(query, { kind: "failed" });

    exact(FAILED);
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].tagName).toBe("A");
    expect(links[0].textContent?.trim()).toBe("Thử lại");
    expect(links[0].getAttribute("href")).toBe("/?type=APARTMENT&page=2&page=x&q=a%23b");
    expect(links[0].getAttribute("href")).not.toContain("#");
    expect(container.querySelector("ul, li, nav")).toBeNull();
    expect(container.textContent).not.toContain(ORDER);
    expect(container.textContent).not.toContain(EMPTY);
  });

  it("homeListingsList_unreadableCard_failedNotThrown", async () => {
    const broken = { ...PUBLIC_LISTING_CARD, monthlyRent: null } as unknown as PublicListingCard;
    const { container } = await show({}, ok(listOf([...cards(2), broken])));

    exact(FAILED);
    expect(container.querySelector("ul, li, nav")).toBeNull();
    expect(container.textContent).not.toContain(ORDER);
  });

  it("homeListingsList_links_onlyTheAllowedSet", async () => {
    const retry = "/?page=7&type=HOUSE";
    const states: Array<[Query, PublicListingsResult]> = [
      [{ page: "2" }, ok(listOf(cards(20), { count: 57, hasNext: true }))],
      [{ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true }))],
      [{ page: "7" }, ok(listOf([], { count: 25 }))],
      [{ page: "7", type: "HOUSE" }, { kind: "failed" }],
    ];
    for (const [query, result] of states) {
      const { container, unmount } = await show(query, result);

      const hrefs = [...container.querySelectorAll("a[href]")].map((link) => link.getAttribute("href") ?? "");
      expect(hrefs.length, JSON.stringify(query)).toBeGreaterThan(0);
      for (const href of hrefs) {
        expect(ALLOWED.some((pattern) => pattern.test(href)) || href === retry, href).toBe(true);
      }
      // The search link once in the shown states (page 2, and page 50 with the cap), never past the end or on a failure.
      const shown = result.kind === "ok" && result.list.cards.length > 0;
      expect(occurrences(container, SEE_ALL), JSON.stringify(query)).toBe(shown ? 1 : 0);
      expect(container.textContent).not.toContain("43space kiểm tra những gì?");
      unmount();
    }
  });

  // listing-search E07-S8 spec 3.7 (US-11 AC-8, BR-15; E07S8-D15): one line under the pager with the search link, or
  // the cap line carrying it after the cap sentence; no such link in the other states.
  it("homeListingsList_seeAll_shownStatesOnly", async () => {
    linkProps.length = 0;
    const paged = await show({ page: "2" }, ok(listOf(cards(20), { count: 57, hasNext: true })));
    const pager = screen.getByRole("navigation", { name: "Các trang tin cho thuê" });
    const link = screen.getByRole("link", { name: SEE_ALL });
    expect(link.getAttribute("href")).toBe("/rentals/long-term");
    expect(link.textContent?.trim()).toBe(SEE_ALL);
    const line = link.parentElement as HTMLElement;
    expect(line.textContent?.trim()).toBe(SEE_ALL);
    expect(pager.contains(line)).toBe(false);
    expect(before(pager, line)).toBe(true);
    expect(occurrences(paged.container, SEE_ALL)).toBe(1);
    expect(linkProps.filter((props) => props.href === "/rentals/long-term").map((props) => props.prefetch)).toEqual([
      false,
    ]);
    paged.unmount();

    // One page: no pager, the line under the cards.
    const single = await show({}, ok(listOf(cards(3), { count: 3 })));
    const grid = single.container.querySelector("ul") as HTMLElement;
    const lone = screen.getByRole("link", { name: SEE_ALL });
    expect(grid.contains(lone)).toBe(false);
    expect(before(grid, lone)).toBe(true);
    expect(occurrences(single.container, SEE_ALL)).toBe(1);
    single.unmount();

    // Page 50 with a capped count: the cap sentence keeps its own element, and the link follows it on that line.
    const capped = await show({ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true })));
    const cap = exact(CAP_NOTE);
    const capLink = screen.getByRole("link", { name: SEE_ALL });
    expect(cap.contains(capLink)).toBe(false);
    expect(cap.parentElement?.contains(capLink)).toBe(true);
    expect(before(cap, capLink)).toBe(true);
    expect(cap.parentElement?.textContent?.trim()).toBe(`${CAP_NOTE}${SEE_ALL}`);
    expect(occurrences(capped.container, SEE_ALL)).toBe(1);
    capped.unmount();

    const others: Array<[Query, PublicListingsResult]> = [
      [{}, ok(listOf([]))],
      [{ page: "7" }, ok(listOf([], { count: 25 }))],
      [{ page: "2" }, { kind: "failed" }],
    ];
    for (const [query, result] of others) {
      const { container, unmount } = await show(query, result);
      expect(screen.queryByRole("link", { name: SEE_ALL }), JSON.stringify(query)).toBeNull();
      expect(occurrences(container, SEE_ALL), JSON.stringify(query)).toBe(0);
      unmount();
    }
  });

  // listing-search E07-S9 spec 3.1, 3.5 (BR-20 reverses E07-S8's "the form's parameters change nothing"; E-21, E-27): the
  // home address's search is read as applied; an unknown ward and the old search card's four parameters are not.
  it("homeListingsList_addressSearch_readAsApplied", async () => {
    const result = ok(listOf(cards(20), { count: 57, hasNext: true }));
    await show(
      {
        page: "2",
        ward: ["99999", "20242"],
        "rent-from": "5000000",
        "rent-to": "7999999",
        sort: "rent-asc",
        type: "APARTMENT",
        area: "48",
        minPrice: "1000000",
        maxPrice: "9000000",
      },
      result,
    );

    expect(vi.mocked(readPublicListingSearch).mock.calls).toEqual([
      [{ page: 2, province: "48", ward: ["20242"], rentFrom: 5_000_000, rentTo: 7_999_999, sort: "RENT_ASC" }, expect.any(Headers)],
    ]);
    // The pager's addresses keep the applied search and nothing else.
    expect(screen.getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe(
      "/?ward=20242&rent-from=5000000&rent-to=7999999&sort=rent-asc&page=3#home-listings",
    );
    vi.mocked(readPublicListingSearch).mockReset();

    await show({ page: "2", ward: "99999", type: "APARTMENT", area: "48", minPrice: "1000000", maxPrice: "9000000" }, result);

    expect(vi.mocked(readPublicListingSearch).mock.calls).toEqual([[{ page: 2 }, expect.any(Headers)]]);
  });

  it("homeListingsList_noStructuredData", async () => {
    const { container } = await show({}, ok(listOf(cards(20), { count: 142, hasNext: true })));

    expect(container.querySelector('script, [itemscope], [itemprop], [itemtype], [vocab], [typeof]')).toBeNull();
  });

  it("homeListingsList_switchOff_nothingAndNoRead", async () => {
    flag.enabled = false;

    const { container } = await show({ page: "2" }, ok(listOf(cards(3))));

    expect(container.innerHTML).toBe("");
    expect(readPublicListingSearch).not.toHaveBeenCalled();
    expect(readProvinces).not.toHaveBeenCalled();
    expect(readProvinceWards).not.toHaveBeenCalled();
  });

  it("homeListingsList_numberedPaginationNoPrefetch", async () => {
    linkProps.length = 0;
    const { unmount } = await show({ page: "3" }, ok(listOf(cards(20), { count: 142, hasNext: true })));

    const pager = screen.getByRole("navigation", { name: "Các trang tin cho thuê" });
    const numbers = within(pager)
      .getAllByRole("link")
      .filter((link) => /^Trang \d+$/.test(link.getAttribute("aria-label") ?? ""));
    expect(numbers.map((link) => link.getAttribute("aria-label"))).toEqual(
      expect.arrayContaining(["Trang 1", "Trang 3", "Trang 8"]),
    );
    const current = numbers.find((link) => link.getAttribute("aria-current") === "page");
    expect(current?.getAttribute("aria-label")).toBe("Trang 3");
    expect(current?.getAttribute("href")).toBe("/?page=3#home-listings");
    expect(within(pager).getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe("/?page=2#home-listings");
    expect(within(pager).getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe("/?page=4#home-listings");
    exact("Trang 3/8");
    // Every link of the block, the page links and the cards, opens without a prefetch (E07S13-D4).
    expect(linkProps.length).toBeGreaterThan(numbers.length);
    for (const props of linkProps) expect(props.prefetch, String(props.href)).toBe(false);
    unmount();

    // One page: no pager, as before the numbered look.
    await show({}, ok(listOf(cards(3), { count: 3 })));
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
