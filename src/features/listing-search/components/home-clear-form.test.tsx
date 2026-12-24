import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import type { HomeSearch } from "../lib/home-search-state";

import { HomeClearForm } from "./home-clear-form";
import { inHomePage } from "./home-search.test-support";

// "Xóa bộ lọc" of the home block (listing-search E07-S9 spec 3.3, 3.4, 6.3; Q-3 row 3): only while an area or a range is
// applied; it leads to `/`, whatever the order and the page, in place and without a scroll of its own.
const AREA = { kind: "ward", code: "20194", provinceCode: "48" } as const;

describe("HomeClearForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("homeClearForm_onlyWithFilter_leadsToRoot", async () => {
    // No area and no range: nothing, whatever the order and page.
    const none = render(inHomePage(<HomeClearForm applied={{ area: null, range: null, order: "rent-asc", page: 2 }} />));
    expect(none.container.innerHTML).toBe("");
    none.unmount();

    const filtered: HomeSearch[] = [
      { area: AREA, range: null, order: "latest", page: 1 },
      { area: null, range: "range3", order: "rent-desc", page: 4 },
      { area: AREA, range: "range1", order: "rent-asc", page: 50 },
    ];
    for (const applied of filtered) {
      router.push.mockReset();
      const view = render(inHomePage(<HomeClearForm applied={applied} />));
      const button = screen.getByRole("button", { name: "Xóa bộ lọc" });
      expect(button.getAttribute("type")).toBe("submit");
      expect(view.container.querySelector("a")).toBeNull();
      // The prototype's look: 12 px, underlined, muted; a 24 px target with the focus outline.
      for (const token of ["text-caption", "underline", "text-ink-muted", "min-h-6", "focus-visible:outline-focus"]) {
        expect(button.className).toContain(token);
      }

      await act(async () => {
        fireEvent.click(button);
      });
      expect(router.push.mock.calls).toEqual([["/", { scroll: false }]]);
      expect(router.replace).not.toHaveBeenCalled();
      view.unmount();
    }
  });
});
