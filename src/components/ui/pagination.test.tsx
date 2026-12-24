import { fireEvent, render, screen, within } from "@testing-library/react";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { numberedPageTokens } from "./pagination-range";
import { Pagination } from "./pagination";

const props = {
  hrefFor: (page: number) => `/list?page=${page}`,
  label: "Pages",
  previousLabel: "Previous",
  nextLabel: "Next",
};

// Pin (design-system-foundation spec 6.4): the links, the summary and the inactive ends of every pager.
describe("Pagination (pin)", () => {
  it("pagination_linksSummaryAndEnds", () => {
    const single = render(<Pagination {...props} page={1} totalPages={1} summary="Page 1 / 1" />);
    expect(single.container.innerHTML).toBe("");
    single.unmount();

    const middle = render(<Pagination {...props} page={2} totalPages={3} summary="Page 2 / 3" />);
    const nav = screen.getByRole("navigation", { name: "Pages" });
    const previous = within(nav).getByRole("link", { name: "Previous" });
    const next = within(nav).getByRole("link", { name: "Next" });
    expect(previous.getAttribute("href")).toBe("/list?page=1");
    expect(previous.getAttribute("rel")).toBe("prev");
    expect(next.getAttribute("href")).toBe("/list?page=3");
    expect(next.getAttribute("rel")).toBe("next");
    expect(within(nav).getByText("Page 2 / 3").getAttribute("aria-live")).toBe("polite");
    middle.unmount();

    render(<Pagination {...props} page={1} totalPages={3} summary="Page 1 / 3" />);
    const first = screen.getByRole("navigation", { name: "Pages" });
    expect(within(first).queryByRole("link", { name: "Previous" })).toBeNull();
    expect(within(first).getByText("Previous").getAttribute("aria-disabled")).toBe("true");
    expect(within(first).getByRole("link", { name: "Next" }).getAttribute("href")).toBe("/list?page=2");
  });
});

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const LINK_LOOK = ["border-line-strong", "bg-surface", "text-ink"];
const END_LOOK = ["border-line", "bg-disabled-surface", "text-disabled-ink"];

// design-system-foundation spec 4.5, 4.6 "Pagination": the links' focus outline and the inactive end's own look.
describe("Pagination looks", () => {
  it("pagination_linksFocusOutline", () => {
    render(<Pagination {...props} page={2} totalPages={3} summary="Page 2 / 3" />);

    for (const name of ["Previous", "Next"]) {
      const tokens = classTokens(screen.getByRole("link", { name }));
      expect(tokens).toEqual(
        expect.arrayContaining(["focus-visible:outline-2", "focus-visible:outline-offset-2", "focus-visible:outline-focus"]),
      );
      expect(tokens).not.toContain("focus-visible:outline-violet-600");
    }
  });

  it("pagination_inactiveEndHoldsOnlyTheDisabledLook", () => {
    render(<Pagination {...props} page={1} totalPages={3} summary="Page 1 / 3" />);

    const end = classTokens(screen.getByText("Previous"));
    expect(end).toEqual(expect.arrayContaining(END_LOOK));
    expect(end.filter((token) => LINK_LOOK.includes(token) || token.startsWith("hover:"))).toEqual([]);
    const link = classTokens(screen.getByRole("link", { name: "Next" }));
    expect(link).toEqual(expect.arrayContaining(LINK_LOOK));
    expect(link.filter((token) => END_LOOK.includes(token))).toEqual([]);
  });
});

// listing-search E07S13-D16: a pager may leave out its inactive ends (the home list); the default keeps them.
describe("Pagination inactive ends", () => {
  it("pagination_inactiveEndsHidden_noInactiveEnd", () => {
    const first = render(<Pagination {...props} page={1} totalPages={3} summary="Page 1 / 3" inactiveEnds="hidden" />);
    const firstNav = screen.getByRole("navigation", { name: "Pages" });
    expect(within(firstNav).queryByText("Previous")).toBeNull();
    expect(within(firstNav).getByText("Page 1 / 3").getAttribute("aria-live")).toBe("polite");
    expect(within(firstNav).getByRole("link", { name: "Next" }).getAttribute("href")).toBe("/list?page=2");
    first.unmount();

    render(<Pagination {...props} page={3} totalPages={3} summary="Page 3 / 3" inactiveEnds="hidden" />);
    const lastNav = screen.getByRole("navigation", { name: "Pages" });
    expect(within(lastNav).queryByText("Next")).toBeNull();
    expect(within(lastNav).getByText("Page 3 / 3").getAttribute("aria-live")).toBe("polite");
    expect(within(lastNav).getByRole("link", { name: "Previous" }).getAttribute("href")).toBe("/list?page=2");
    expect(lastNav.querySelector('[aria-disabled="true"]')).toBeNull();
  });

  it("pagination_inactiveEndsDefault_disabledEnds", () => {
    render(<Pagination {...props} page={3} totalPages={3} summary="Page 3 / 3" />);
    const nav = screen.getByRole("navigation", { name: "Pages" });
    expect(within(nav).queryByRole("link", { name: "Next" })).toBeNull();
    expect(within(nav).getByText("Next").getAttribute("aria-disabled")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Previous" }).getAttribute("href")).toBe("/list?page=2");
  });
});

// listing-search E07-S9 spec 6.1, 6.3 (E07S9-D10): an optional `onNavigate` takes the place of a link's own navigation
// on a plain click; a click with a modifier key stays the browser's, and without the property nothing changes. Under
// Vitest `next/link` is the Pages Router's link, which navigates through the router of `RouterContext`: a stub here,
// whose watched `push` is the link's own navigation.
describe("Pagination onNavigate", () => {
  function withRouter(node: ReactNode) {
    const linkRouter = {
      pathname: "/",
      asPath: "/",
      query: {},
      prefetch: vi.fn(async () => {}),
      push: vi.fn<(href: string) => Promise<boolean>>(async () => true),
      replace: vi.fn<(href: string) => Promise<boolean>>(async () => true),
    };
    return { linkRouter, node: <RouterContext.Provider value={linkRouter as unknown as NextRouter}>{node}</RouterContext.Provider> };
  }

  it("pagination_onNavigate_calledForPlainClickOnly", () => {
    const onNavigate = vi.fn();
    const numbered = { ...props, display: "numbered" as const, page: 2, totalPages: 5, summary: "Trang 2 / 5", pageLabel: (page: number) => `Trang ${page}` };
    const own = withRouter(<Pagination {...numbered} onNavigate={onNavigate} />);
    const view = render(own.node);

    // A plain click on a number and on each end: the step with its page, never the link's own navigation.
    for (const [name, page] of [["Trang 4", 4], ["Previous", 1], ["Next", 3]] as const) {
      const link = screen.getByRole("link", { name });
      fireEvent.click(link);
      expect(onNavigate, name).toHaveBeenLastCalledWith(page);
      // The address stays on the link, for a new tab or a page without JavaScript.
      expect(link.getAttribute("href"), name).toBe(`/list?page=${page}`);
    }
    expect(onNavigate).toHaveBeenCalledTimes(3);
    expect(own.linkRouter.push).not.toHaveBeenCalled();

    // A click with Ctrl opens a new tab: neither the step nor the link's navigation.
    onNavigate.mockClear();
    fireEvent.click(screen.getByRole("link", { name: "Trang 4" }), { ctrlKey: true });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(own.linkRouter.push).not.toHaveBeenCalled();
    view.unmount();

    // Without the property: a plain click is the link's own navigation, to the link's address.
    const plain = withRouter(<Pagination {...numbered} />);
    render(plain.node);
    fireEvent.click(screen.getByRole("link", { name: "Trang 4" }));
    expect(plain.linkRouter.push.mock.calls.map(([href]) => href)).toEqual(["/list?page=4"]);
  });
});

describe("Pagination numbered mode", () => {
  it("pagination_numberedCurrentPageIsInk", () => {
    render(<Pagination {...props} display="numbered" page={4} totalPages={9} summary="Page 4 / 9" pageLabel={(page) => `Trang ${page}`} />);

    const link = screen.getByRole("link", { name: "Trang 4" });
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(link.getAttribute("href")).toBe("/list?page=4");
    expect(classTokens(link)).toEqual(expect.arrayContaining(["bg-primary", "text-ink-inverse", "rounded-base"]));
    expect(screen.getAllByText("…").map((gap) => gap.getAttribute("aria-hidden"))).toEqual(["true", "true"]);
  });

  it("pagination_numberedEndsKeepTheirWords", () => {
    render(<Pagination {...props} display="numbered" page={2} totalPages={4} summary="Trang 2 / 4" previousLabel="Trước" nextLabel="Sau" />);

    for (const name of ["Trước", "Sau"]) {
      const link = screen.getByRole("link", { name });
      expect(link.textContent).toBe(name);
      expect(link.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    }
    expect(screen.getByText("Trang 2 / 4").getAttribute("aria-live")).toBe("polite");
  });

  const allSeven = [1, 2, 3, 4, 5, 6, 7];
  const cases = [
    [1, 1, [1]],
    [7, 1, allSeven],
    [7, 3, allSeven],
    [7, 4, allSeven],
    [7, 5, allSeven],
    [7, 7, allSeven],
    [8, 1, [1, 2, 3, 4, "…", 8]],
    [8, 3, [1, 2, 3, 4, "…", 8]],
    [8, 4, [1, "…", 3, 4, 5, "…", 8]],
    [8, 6, [1, "…", 5, 6, 7, 8]],
    [8, 8, [1, "…", 5, 6, 7, 8]],
    [50, 1, [1, 2, 3, 4, "…", 50]],
    [50, 3, [1, 2, 3, 4, "…", 50]],
    [50, 4, [1, "…", 3, 4, 5, "…", 50]],
    [50, 25, [1, "…", 24, 25, 26, "…", 50]],
    [50, 48, [1, "…", 47, 48, 49, 50]],
    [50, 50, [1, "…", 47, 48, 49, 50]],
  ] as const;
  it.each(cases)("pagination_numberedTokensMatchPrototype (%i pages, current %i)", (total, current, expected) => {
    expect(numberedPageTokens(total, current)).toEqual(expected);
  });
});
