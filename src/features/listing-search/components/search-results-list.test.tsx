import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/link as it is, with the props of each link recorded, so a test can read `prefetch`.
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

import { cards, listOf } from "../lib/public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, appliedOf, s, t } from "../lib/search-place.test-support";
import type { PlaceCatalog } from "../types";

import { SearchResultsList } from "./search-results-list";

/** The catalog the page read, for the place of the cards (listing-search E07-S9 spec 3.8). */
const CATALOG: PlaceCatalog = { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU]]]) };

// The cards and the pager of a search page (listing-search E07-S8 spec 3.4 items 6 to 8; BR-5, BR-7; S8-AC-12): the
// E07-S13 card unchanged, one column on phones, the numbered pager without inactive ends and without prefetch, its
// links the canonical addresses of the same search; on page 50 of a capped count the cap sentence and no "Trang sau".
const CAP_NOTE = "Chỉ xem được 1.000 tin đầu. Hãy thêm bộ lọc để thu hẹp kết quả.";

function before(first: Node, second: Node): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe("SearchResultsList", () => {
  beforeEach(() => {
    linkProps.length = 0;
  });

  it("searchResultsList_cardsAndPager_noPrefetch", () => {
    const applied = appliedOf({ province: DA_NANG, order: "rent-asc", page: 3 });
    const { container, unmount } = render(
      <SearchResultsList list={listOf(cards(20), { count: 150, hasNext: true })} applied={applied} catalog={CATALOG} totalPages={8} s={s} t={t} />,
    );

    const grid = container.querySelector("ul");
    expect(grid?.querySelectorAll(":scope > li")).toHaveLength(20);
    expect(grid?.className).toContain("grid-cols-1");
    expect(within(grid as HTMLElement).getByText("Tin số 1")).toBeTruthy();
    const pager = screen.getByRole("navigation", { name: "Các trang kết quả tìm kiếm" });
    expect(before(grid as Node, pager)).toBe(true);
    expect(within(pager).getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe(
      "/rentals/long-term?province=48&sort=rent-asc&page=2",
    );
    expect(within(pager).getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe(
      "/rentals/long-term?province=48&sort=rent-asc&page=4",
    );
    expect(within(pager).getByRole("link", { name: "Trang 1" }).getAttribute("href")).toBe(
      "/rentals/long-term?province=48&sort=rent-asc",
    );
    expect(within(pager).getByRole("link", { name: "Trang 3" }).getAttribute("aria-current")).toBe("page");
    expect(within(pager).getByText("Trang 3/8")).toBeTruthy();
    expect(container.querySelector("[aria-disabled]")).toBeNull();
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    // Every link, the cards and the pages, opens without a prefetch: each page is a list read.
    expect(linkProps.length).toBeGreaterThan(20);
    for (const props of linkProps) expect(props.prefetch, String(props.href)).toBe(false);
    unmount();

    // One page: the cards and no pager.
    const one = render(<SearchResultsList list={listOf(cards(3))} applied={appliedOf()} catalog={CATALOG} totalPages={1} s={s} t={t} />);
    // listing-search E07-S9 spec 3.8: a card holds lists of its own, so the cards are the grid's own items.
    expect(one.container.querySelector("ul")?.querySelectorAll(":scope > li")).toHaveLength(3);
    expect(one.container.querySelector("nav")).toBeNull();
  });

  it("searchResultsList_page50Capped_capNoteNoNext", () => {
    const applied = appliedOf({ order: "rent-desc", page: 50 });
    const { container, unmount } = render(
      <SearchResultsList list={listOf(cards(20), { count: 1000, countCapped: true })} applied={applied} catalog={CATALOG} totalPages={50} s={s} t={t} />,
    );

    const pager = screen.getByRole("navigation", { name: "Các trang kết quả tìm kiếm" });
    const cap = screen.getByText(CAP_NOTE);
    expect(cap.tagName).toBe("P");
    expect(cap.textContent?.trim()).toBe(CAP_NOTE);
    expect(before(pager, cap)).toBe(true);
    expect(screen.queryByText("Trang sau")).toBeNull();
    expect(within(pager).getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe(
      "/rentals/long-term?sort=rent-desc&page=49",
    );
    expect(container.querySelector("[aria-disabled]")).toBeNull();
    unmount();

    // Page 50 of a count that is not capped, and page 49 of a capped one: no cap sentence.
    const uncapped = render(
      <SearchResultsList list={listOf(cards(20), { count: 1000 })} applied={appliedOf({ page: 50 })} catalog={CATALOG} totalPages={50} s={s} t={t} />,
    );
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    uncapped.unmount();
    render(
      <SearchResultsList
        list={listOf(cards(20), { count: 1000, countCapped: true, hasNext: true })}
        applied={appliedOf({ page: 49 })}
        catalog={CATALOG}
        totalPages={50}
        s={s}
        t={t}
      />,
    );
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
    expect(screen.getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe("/rentals/long-term?page=50");
  });

  // listing-search E07-S9 spec 3.6 (BR-6): each page link is the canonical address of the same search, its rents included.
  it("searchResultsList_pager_keepsTheRents", () => {
    const applied = appliedOf({ province: DA_NANG, rentFrom: 0, rentTo: 8_000_000, order: "rent-asc", page: 2 });
    render(
      <SearchResultsList list={listOf(cards(20), { count: 57, hasNext: true })} applied={applied} catalog={CATALOG} totalPages={3} s={s} t={t} />,
    );

    const pager = screen.getByRole("navigation", { name: "Các trang kết quả tìm kiếm" });
    expect(within(pager).getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe(
      "/rentals/long-term?province=48&rent-from=0&rent-to=8000000&sort=rent-asc",
    );
    expect(within(pager).getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe(
      "/rentals/long-term?province=48&rent-from=0&rent-to=8000000&sort=rent-asc&page=3",
    );
  });

  it("searchResultsList_noStructuredData", () => {
    const { container } = render(
      <SearchResultsList list={listOf(cards(5), { count: 45, hasNext: true })} applied={appliedOf()} catalog={CATALOG} totalPages={3} s={s} t={t} />,
    );

    // ADR-012 decision 1, spec 3.5: no structured data and no script on the list.
    expect(container.querySelector("script, [itemscope], [itemprop], [itemtype]")).toBeNull();
    expect(container.innerHTML).not.toContain("ld+json");
    expect(container.innerHTML).not.toContain("schema.org");
  });
});
