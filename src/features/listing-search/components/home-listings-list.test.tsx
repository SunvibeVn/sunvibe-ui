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
// The steps of the results row go through the page's provider, whose router is replaced (spec 6.1).
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { PUBLIC_LISTING_CARD, cards, listOf } from "../lib/public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, HOA_VANG, SON_TRA } from "../lib/search-place.test-support";
import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import { readPublicListingSearch } from "../services/public-listings-api";
import type { PublicListingCard, PublicListingsResult } from "../types";

import { HomeListingsList } from "./home-listings-list";
import { HomeListingsPanel } from "./home-listings-panel";
import { inHomePage } from "./home-search.test-support";

// The home list inside its section (listing-search E07-S13 spec E07S13-D2, D4, section 5; AC-1, AC-3, AC-5, AC-6, AC-8,
// AC-9; as E07-S9 spec 3.4 changes it: US-11 AC-3, AC-4, AC-8, BR-15, BR-16; E07S9-D15): one read of the page the
// address gives, then one of the states, each sentence the whole text of one element; the results row above the cards.
type Query = Record<string, string | string[] | undefined>;

const ORDER = "Xếp theo: Ngày xác nhận gần nhất";
const EMPTY = "Hiện chưa có tin cho thuê nào.";
const FAILED = "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.";
const PAST_END = "Trang này không còn tin.";
const CAP_NOTE = "Chỉ xem được 1.000 tin đầu ở đây.";
const CAP_NARROW = "Hãy chọn khu vực hoặc khoảng giá để thu hẹp.";
const NO_MATCH = "Chưa có căn hộ phù hợp. Hãy thử khu vực hoặc mức giá khác.";
const CLEAR = "Xóa bộ lọc";
const PAGES = "Phân trang căn hộ";

/** A filtered home address: a ward of the catalog, the second range, an order and a page. */
const FILTERED: Query = { ward: "20194", "rent-from": "5000000", "rent-to": "7999999", sort: "rent-desc" };

const ok = (list: ReturnType<typeof listOf>): PublicListingsResult => ({ kind: "ok", list });

/** The block's list, in the vi messages and the page's provider, as the home page holds it (spec 6.1). */
async function show(query: Query, result: PublicListingsResult) {
  vi.mocked(readPublicListingSearch).mockResolvedValue(result);
  return render(inHomePage(await HomeListingsList({ searchParams: Promise.resolve(query) })));
}

/** The results row: the count's element, "Sắp xếp:" and the clear buttons in it. */
function resultsRow() {
  const sort = screen.getByRole("combobox", { name: "Sắp xếp:" }) as HTMLSelectElement;
  const row = sort.closest("form")?.parentElement as HTMLElement;
  return { row, sort };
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

/** The names of a home address, in the order of spec 3.1. */
const HOME_NAMES = ["ward", "province", "rent-from", "rent-to", "sort", "page"];

/** A home address with the block's fragment whose query holds only the names of spec 3.1, each once, in their order. */
function isHomeAddress(href: string): boolean {
  const match = /^\/(?:\?([^#]+))?#home-listings$/.exec(href);
  if (match === null) return false;
  const at = [...new URLSearchParams(match[1] ?? "")].map(([name]) => HOME_NAMES.indexOf(name));
  return at.every((index, position) => index !== -1 && (position === 0 || at[position - 1] < index));
}

/** Every address a link of the block may open (AC-9), besides the retry address of the request. */
const ALLOWED = [/^\/properties\/([a-z0-9]+(-[a-z0-9]+)*-)?td-[2-9a-hj-np-z]{4}-[2-9a-hj-np-z]{4}$/];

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

  // Replaces homeListingsList_shown_countGridPagerCapInOrder (E07-S9 spec 3.4, 6.3; Q-3 rows 3 and 4): the results row in
  // place of the count line, then the grid, the pager and the cap sentence.
  it("homeListingsList_shown_resultsRowGridPagerInOrder", async () => {
    const { container } = await show({ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true })));

    const count = exact("Tìm thấy hơn 1.000 căn hộ");
    expect(count.tagName).toBe("P");
    expect([...count.classList]).toEqual(expect.arrayContaining(["text-meta", "font-semibold", "tabular-nums", "text-ink"]));
    // The row: the count (and "Xóa bộ lọc" while a filter applies) at one end, "Sắp xếp:" at the other, wrapping; 12 px
    // above the cards; no rule under it.
    const { row, sort } = resultsRow();
    expect(row.contains(count)).toBe(true);
    expect([...row.classList]).toEqual(
      expect.arrayContaining(["flex", "flex-wrap", "items-center", "justify-between", "gap-x-3.5", "gap-y-2", "mb-3"]),
    );
    expect(row.className).not.toMatch(/border/);
    expect(before(count, sort)).toBe(true);
    expect(sort.disabled).toBe(false);
    expect(sort.value).toBe("");
    expect(screen.queryByRole("button", { name: CLEAR })).toBeNull();
    const grid = container.querySelector("ul");
    expect(grid?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(grid?.className).toContain("grid-cols-1");
    expect(grid?.className).toContain("tablet:grid-cols-3");
    expect(grid?.className).toContain("tablet:max-compact:grid-cols-2");
    const pager = screen.getByRole("navigation", { name: PAGES });
    const cap = exact(CAP_NOTE);
    expect(before(row, grid as Node) && before(grid as Node, pager) && before(pager, cap)).toBe(true);
    expect(screen.queryByText("Trang sau")).toBeNull();
    expect(screen.getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe("/?page=49#home-listings");
    exact("Trang 50/50");
    expect(container.querySelector("[aria-disabled]")).toBeNull();
    expect(container.textContent).not.toContain(ORDER);
    expect(vi.mocked(readPublicListingSearch).mock.calls).toEqual([[{ page: 50 }, expect.any(Headers)]]);
  });

  it("homeListingsList_countLines_bothForms", async () => {
    const first = await show({}, ok(listOf(cards(20), { count: 142, hasNext: true })));
    exact("Tìm thấy 142 căn hộ");
    expect(first.container.querySelector("ul")?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    first.unmount();

    const capped = await show({}, ok(listOf(cards(20), { count: 1000, countCapped: true, hasNext: true })));
    exact("Tìm thấy hơn 1.000 căn hộ");
    expect(capped.container.querySelector("ul")?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    capped.unmount();

    await show({}, ok(listOf(cards(3), { count: 1000 })));
    exact("Tìm thấy 1.000 căn hộ");
  });

  it("homeListingsList_pageOne_noPreviousEnd", async () => {
    const { container } = await show({ page: ["abc", "x"] }, ok(listOf(cards(20), { count: 57, hasNext: true })));

    expect(screen.queryByText("Trang trước")).toBeNull();
    expect(screen.getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe("/?page=2#home-listings");
    exact("Trang 1/3");
    expect(container.querySelector("[aria-disabled]")).toBeNull();
    expect(vi.mocked(readPublicListingSearch).mock.calls[0][0]).toEqual({ page: 1 });
  });

  // E07-S9 spec 3.4 (US-11 AC-4, AC-9, BR-16, E-17): no listing and no search, the results row with 0 and the sort box
  // disabled beside the empty sentence; no "Xóa bộ lọc", no sample.
  it("homeListingsList_empty_emptySentence", async () => {
    for (const page of ["1", "7"]) {
      const { container, unmount } = await show({ page }, ok(listOf([])));

      const count = exact("Tìm thấy 0 căn hộ");
      const { sort } = resultsRow();
      expect(sort.disabled).toBe(true);
      const sentence = exact(EMPTY);
      expect(before(count, sentence)).toBe(true);
      expect(screen.queryByRole("button", { name: CLEAR })).toBeNull();
      expect(container.querySelector("ul, li, nav, a")).toBeNull();
      expect(container.textContent).not.toContain(NO_MATCH);
      expect(container.textContent).not.toContain(FAILED);
      unmount();
    }
  });

  // E07-S9 spec 3.4 (US-11 AC-4, BR-16, E-28): count 0 with an area or a range applied: the row with 0, the sort box
  // disabled, the sentence and "Xóa bộ lọc" twice, in the row and with the sentence; no other suggestion.
  it("homeListingsList_noMatch_sentenceClearDisabledSort", async () => {
    const filters: Query[] = [FILTERED, { ward: "20242" }, { "rent-from": "12000000" }];
    for (const query of filters) {
      const { container, unmount } = await show(query, ok(listOf([])));

      const count = exact("Tìm thấy 0 căn hộ");
      const { row, sort } = resultsRow();
      expect(sort.disabled, JSON.stringify(query)).toBe(true);
      const sentence = exact(NO_MATCH);
      const clears = screen.getAllByRole("button", { name: CLEAR });
      expect(clears).toHaveLength(2);
      expect(row.contains(clears[0])).toBe(true);
      expect(before(count, sentence) && before(sentence, clears[1])).toBe(true);
      expect(row.contains(clears[1])).toBe(false);
      expect(sentence.parentElement?.contains(clears[1])).toBe(true);
      expect(container.querySelector("ul, li, nav, a")).toBeNull();
      expect(container.textContent).not.toContain(EMPTY);
      unmount();
    }
  });

  it("homeListingsList_pastEnd_sentenceAndFirstPageLink", async () => {
    const plain = await show({ page: "3" }, ok(listOf([], { count: 25 })));

    const count = exact("Tìm thấy 25 căn hộ");
    const sentence = exact(PAST_END);
    const link = screen.getByRole("link", { name: "Về trang đầu" });
    expect(link.getAttribute("href")).toBe("/#home-listings");
    expect(link.textContent?.trim()).toBe("Về trang đầu");
    expect(before(count, sentence) && before(sentence, link)).toBe(true);
    expect(resultsRow().sort.disabled).toBe(false);
    expect(plain.container.querySelector("ul, li, nav")).toBeNull();
    expect(plain.container.querySelectorAll("a")).toHaveLength(1);
    plain.unmount();

    // With a filter: page 1 of the same search, and "Xóa bộ lọc" in the row.
    const { container } = await show({ ...FILTERED, page: "3" }, ok(listOf([], { count: 25 })));
    expect(screen.getByRole("link", { name: "Về trang đầu" }).getAttribute("href")).toBe(
      "/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc#home-listings",
    );
    expect(screen.getAllByRole("button", { name: CLEAR })).toHaveLength(1);
    expect(resultsRow().sort.value).toBe("rent-desc");
    expect(container.querySelectorAll("a")).toHaveLength(1);
  });

  // E07-S9 spec 3.4 (US-11 AC-3, BR-15): page 50 with a capped count: the cap sentence, then the advice to narrow only
  // while the area or the range has no applied value; no "Trang sau".
  it("homeListingsList_page50Capped_adviceOnlyWhenABoxIsFree", async () => {
    const capped = ok(listOf(cards(20), { count: 1000, countCapped: true }));
    const cases: Array<[Query, boolean]> = [
      [{ page: "50" }, true],
      [{ page: "50", ward: "20194" }, true],
      [{ page: "50", "rent-to": "4999999" }, true],
      [{ ...FILTERED, page: "50" }, false],
    ];
    for (const [query, advice] of cases) {
      const { unmount } = await show(query, capped);

      const cap = exact(CAP_NOTE);
      const narrow = screen.queryByText(CAP_NARROW);
      expect(Boolean(narrow), JSON.stringify(query)).toBe(advice);
      if (narrow !== null) {
        expect(narrow.textContent?.trim()).toBe(CAP_NARROW);
        expect(before(cap, narrow)).toBe(true);
      }
      expect(screen.queryByText("Trang sau")).toBeNull();
      unmount();
    }

    // Below page 50, neither sentence.
    await show({ page: "49" }, capped);
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    expect(screen.queryByText(CAP_NARROW)).toBeNull();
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
    const retries = ["/?page=7&type=HOUSE", "/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc&page=7&type=HOUSE"];
    const states: Array<[Query, PublicListingsResult]> = [
      [{ page: "2" }, ok(listOf(cards(20), { count: 57, hasNext: true }))],
      [{ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true }))],
      [{ page: "7" }, ok(listOf([], { count: 25 }))],
      [{ page: "7", type: "HOUSE" }, { kind: "failed" }],
      // The same states of a filtered search: the links keep the applied search, and only it.
      [{ ...FILTERED, page: "2" }, ok(listOf(cards(20), { count: 57, hasNext: true }))],
      [{ ...FILTERED, page: "50", type: "HOUSE" }, ok(listOf(cards(20), { count: 1000, countCapped: true }))],
      [{ ...FILTERED, page: "7" }, ok(listOf([], { count: 25 }))],
      [{ ...FILTERED, page: "7", type: "HOUSE" }, { kind: "failed" }],
    ];
    for (const [query, result] of states) {
      const { container, unmount } = await show(query, result);

      const hrefs = [...container.querySelectorAll("a[href]")].map((link) => link.getAttribute("href") ?? "");
      expect(hrefs.length, JSON.stringify(query)).toBeGreaterThan(0);
      for (const href of hrefs) {
        const allowed = ALLOWED.some((pattern) => pattern.test(href)) || isHomeAddress(href) || retries.includes(href);
        expect(allowed, href).toBe(true);
        if (isHomeAddress(href) && "ward" in query) expect(href, "the applied search").toMatch(/^\/\?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc/);
      }
      expect(occurrences(container, SEE_ALL), JSON.stringify(query)).toBe(0);
      expect(container.textContent).not.toContain("43space kiểm tra những gì?");
      unmount();
    }
  });

  // Replaces homeListingsList_seeAll_shownStatesOnly (E07-S9 spec 3.4; US-11 AC-8; owner 2026-12-22, point 4): no link,
  // button or text of the block leads to the search page, in any state.
  it("homeListingsList_noLinkToSearchPage", async () => {
    const states: Array<[Query, PublicListingsResult]> = [
      [{ page: "2" }, ok(listOf(cards(20), { count: 57, hasNext: true }))],
      [{}, ok(listOf(cards(3), { count: 3 }))],
      [{ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true }))],
      [{ page: "7" }, ok(listOf([], { count: 25 }))],
      [{}, ok(listOf([]))],
      [FILTERED, ok(listOf([]))],
      [{ page: "2" }, { kind: "failed" }],
    ];
    for (const [query, result] of states) {
      linkProps.length = 0;
      const { container, unmount } = await show(query, result);

      const hrefs = [...container.querySelectorAll("[href], [action], [formaction]")].map(
        (element) => element.getAttribute("href") ?? element.getAttribute("action") ?? element.getAttribute("formaction") ?? "",
      );
      for (const href of hrefs) expect(href, JSON.stringify(query)).not.toMatch(/^\/rentals/);
      expect(linkProps.filter((props) => String(props.href).startsWith("/rentals")), JSON.stringify(query)).toEqual([]);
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

    const pager = screen.getByRole("navigation", { name: PAGES });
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

  // E07-S9 spec 3.4, 6.2 (E07S9-D15): each state hands the hidden status line its sentence, under the block's panel.
  it("homeListingsList_status_eachState", async () => {
    const states: Array<[Query, PublicListingsResult, string]> = [
      [{ page: "3" }, ok(listOf(cards(20), { count: 142, hasNext: true })), "142 căn hộ. Trang 3 trên 8."],
      [{ page: "50" }, ok(listOf(cards(20), { count: 1000, countCapped: true })), "Hơn 1.000 căn hộ. Trang 50 trên 50."],
      [{ page: "7" }, ok(listOf([], { count: 25 })), "25 căn hộ. Trang này không còn tin."],
      [FILTERED, ok(listOf([])), "Không có căn hộ phù hợp."],
      [{}, ok(listOf([])), "Không có căn hộ phù hợp."],
      [{ page: "2" }, { kind: "failed" }, "Chưa tải được danh sách tin."],
    ];
    for (const [query, result, sentence] of states) {
      vi.mocked(readPublicListingSearch).mockResolvedValue(result);
      const list = await HomeListingsList({ searchParams: Promise.resolve(query) });
      const { unmount } = render(inHomePage(<HomeListingsPanel loading="Đang tải danh sách tin…">{list}</HomeListingsPanel>));

      const statuses = document.querySelectorAll("[role='status']");
      expect(statuses, JSON.stringify(query)).toHaveLength(1);
      expect(statuses[0].textContent, JSON.stringify(query)).toBe(sentence);
      unmount();
    }
  });
});
