import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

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
