import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { HomeListingsPanel } from "./home-listings-panel";
import { inHomePage } from "./home-search.test-support";
import { HomeSummaryProvider } from "./home-summary-provider";

// The status sentence of the list on the screen (listing-search E07-S9 spec 6.1; E07S9-D15): the list hands it to the
// page's provider and renders its children, with no element of its own, inside a provider or without one.
describe("HomeSummaryProvider", () => {
  it("homeSummaryProvider_noElementOfItsOwn", () => {
    const alone = render(
      <HomeSummaryProvider summary="142 căn hộ. Trang 3 trên 8.">
        <p>the list</p>
      </HomeSummaryProvider>,
    );
    expect(alone.container.innerHTML).toBe("<p>the list</p>");
    alone.unmount();

    // Inside the page's provider: still only its children; the panel's status line says the sentence.
    const { container } = render(
      inHomePage(
        <HomeListingsPanel loading="Đang tải danh sách tin…">
          <HomeSummaryProvider summary="142 căn hộ. Trang 3 trên 8.">
            <p>the list</p>
          </HomeSummaryProvider>
        </HomeListingsPanel>,
      ),
    );
    const list = screen.getByText("the list");
    expect(list.parentElement?.children).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("142 căn hộ. Trang 3 trên 8.");
    expect(container.querySelectorAll("p")).toHaveLength(2);
  });
});
