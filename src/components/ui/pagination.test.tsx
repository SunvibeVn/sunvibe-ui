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
