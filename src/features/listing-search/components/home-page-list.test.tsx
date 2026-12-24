import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import messages from "@/i18n/messages/vi.json";

import type { HomeSearch } from "../lib/home-search-state";

import { HomePageList } from "./home-page-list";
import { inHomePage, linkRouterStub } from "./home-search.test-support";

// The pager and "Về trang đầu" of the home block (listing-search E07-S9 spec 3.1, 3.3, 3.4; BR-15; E07S9-D10): links to
// the applied search at a page, with the block's fragment, so a new tab or a page without JavaScript opens at the list;
// a plain click moves in place instead, a click with a modifier key stays the browser's.
const APPLIED: HomeSearch = { area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "rent-desc", page: 3 };
const SEARCH = "ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc";
/** The pager's accessible name, as the messages hold it. */
const PAGES = messages.ListingSearch.home.pages;

describe("HomePageList", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("homePageList_links_searchPageAndFragment", () => {
    const pager = render(inHomePage(<HomePageList applied={APPLIED} totalPages={7} />));

    const nav = screen.getByRole("navigation", { name: PAGES });
    const numbers = within(nav).getAllByRole("link", { name: /^Trang \d+$/ });
    expect(numbers.map((link) => [link.getAttribute("aria-label"), link.getAttribute("href")])).toEqual([
      ["Trang 1", `/?${SEARCH}#home-listings`],
      ...[2, 3, 4, 5, 6, 7].map((page) => [`Trang ${page}`, `/?${SEARCH}&page=${page}#home-listings`]),
    ]);
    expect(within(nav).getByRole("link", { name: "Trang 3" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Trang trước" }).getAttribute("href")).toBe(`/?${SEARCH}&page=2#home-listings`);
    expect(within(nav).getByRole("link", { name: "Trang sau" }).getAttribute("href")).toBe(`/?${SEARCH}&page=4#home-listings`);
    expect(within(nav).getByText("Trang 3/7").getAttribute("aria-live")).toBe("polite");
    pager.unmount();

    // One page: no pager.
    const one = render(inHomePage(<HomePageList applied={{ ...APPLIED, page: 1 }} totalPages={1} />));
    expect(one.container.innerHTML).toBe("");
    one.unmount();

    // Past the end: "Về trang đầu", page 1 of the same search, with the fragment.
    render(inHomePage(<HomePageList applied={{ ...APPLIED, page: 9 }} pastEnd />));
    expect(screen.getByRole("link", { name: "Về trang đầu" }).getAttribute("href")).toBe(`/?${SEARCH}#home-listings`);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("homePageList_modifierClick_noInPlaceMove", async () => {
    const cases: Array<[string, (linkRouter: ReturnType<typeof linkRouterStub>) => ReturnType<typeof render>, string]> = [
      ["a page number", (linkRouter) => render(inHomePage(<HomePageList applied={APPLIED} totalPages={7} />, linkRouter)), "Trang 5"],
      [
        "Về trang đầu",
        (linkRouter) => render(inHomePage(<HomePageList applied={{ ...APPLIED, page: 9 }} pastEnd />, linkRouter)),
        "Về trang đầu",
      ],
    ];
    const targets: Record<string, string> = { "Trang 5": `/?${SEARCH}&page=5`, "Về trang đầu": `/?${SEARCH}` };
    for (const [what, open, name] of cases) {
      router.push.mockReset();
      const linkRouter = linkRouterStub();
      const view = open(linkRouter);

      // With Ctrl: a new tab, neither the step nor the link's own navigation.
      await act(async () => {
        fireEvent.click(screen.getByRole("link", { name }), { ctrlKey: true });
      });
      expect(router.push, what).not.toHaveBeenCalled();
      expect(linkRouter.push, what).not.toHaveBeenCalled();

      // The control: a plain click on the same link is the step, once, to the address without the fragment.
      await act(async () => {
        fireEvent.click(screen.getByRole("link", { name }));
      });
      expect(router.push.mock.calls, what).toEqual([[targets[name], { scroll: false }]]);
      expect(linkRouter.push, what).not.toHaveBeenCalled();
      view.unmount();
    }
  });
});
