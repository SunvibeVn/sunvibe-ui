import { act, fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { type Root, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { HOME_SORT_ID, type HomeSearch } from "../lib/home-search-state";

import { HomeSortForm } from "./home-sort-form";
import { inHomePage } from "./home-search.test-support";
import { HomeSummaryProvider } from "./home-summary-provider";

// "Sắp xếp:" of the home block (listing-search E07-S9 spec 3.3, 3.4, 6.3; BR-4; Q-3 row 5; E07S9-D10, P7): the three
// names, the order in use selected, disabled at 0; a change sorts in place: the applied area and range, the new order,
// page 1, one history entry without a scroll.
const APPLIED: HomeSearch = { area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "rent-desc", page: 3 };

function sortSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Sắp xếp:" }) as HTMLSelectElement;
}

describe("HomeSortForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("homeSortForm_threeNames_orderInUse", async () => {
    const view = render(inHomePage(<HomeSortForm applied={APPLIED} disabled={false} />));

    const select = sortSelect();
    expect(Array.from(select.options, (option) => [option.value, option.textContent])).toEqual([
      ["", "Mới nhất"],
      ["rent-asc", "Giá thấp đến cao"],
      ["rent-desc", "Giá cao đến thấp"],
    ]);
    expect(select.selectedOptions[0]?.textContent).toBe("Giá cao đến thấp");
    expect(select.id).toBe(HOME_SORT_ID);
    expect(select.matches(":disabled")).toBe(false);
    // The prototype's measures: the label 12 px muted; the select 36 px high, 16 px, 13 px from 760 px.
    const label = select.labels?.[0] as HTMLLabelElement;
    expect(label.className).toContain("text-caption");
    expect(label.className).toContain("text-ink-muted");
    for (const token of ["min-h-9", "text-body", "tablet:text-meta"]) expect(select.className).toContain(token);

    await act(async () => {
      fireEvent.change(select, { target: { value: "rent-asc" } });
    });
    expect(router.push.mock.calls).toEqual([["/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-asc", { scroll: false }]]);
    expect(router.replace).not.toHaveBeenCalled();
    view.unmount();

    // "Mới nhất" is the default order: no `sort` in the address.
    router.push.mockReset();
    const latest = render(inHomePage(<HomeSortForm applied={APPLIED} disabled={false} />));
    await act(async () => {
      fireEvent.change(sortSelect(), { target: { value: "" } });
    });
    expect(router.push.mock.calls).toEqual([["/?ward=20194&rent-from=5000000&rent-to=7999999", { scroll: false }]]);
    latest.unmount();

    // At 0 (no match, no listing): disabled, the order in use still shown.
    render(inHomePage(<HomeSortForm applied={{ ...APPLIED, order: "latest" }} disabled />));
    expect(sortSelect().matches(":disabled")).toBe(true);
    expect(sortSelect().selectedOptions[0]?.textContent).toBe("Mới nhất");
  });

  describe("before the page is hydrated", () => {
    const FIRST: HomeSearch = { area: null, range: null, order: "latest", page: 1 };
    /** The select as the home block holds it: in the list's Suspense hole, with the list's status sentence. */
    const hole = () =>
      inHomePage(
        <Suspense fallback={null}>
          <HomeSummaryProvider summary="142 căn hộ. Trang 1 trên 8.">
            <HomeSortForm applied={FIRST} disabled={false} />
          </HomeSummaryProvider>
        </Suspense>,
      );
    let container: HTMLElement;
    let root: Root | null = null;

    beforeEach(() => {
      container = document.createElement("div");
      container.innerHTML = renderToString(hole());
      document.body.append(container);
    });
    afterEach(async () => {
      await act(async () => root?.unmount());
      root = null;
      container.remove();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    /** A choice as a browser makes it: only on an enabled select; the value, then `input`, then `change`. */
    async function chooseAsBrowser(value: string) {
      if (sortSelect().disabled) await vi.waitFor(() => expect(sortSelect().disabled).toBe(false));
      const select = sortSelect();
      select.value = value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }

    it("homeSortForm_choiceWhileHydrating_orderSent: the first choice the select takes is the order sent", async () => {
      // Without `act`, which would hydrate at once: here the choice comes before any part of the page is hydrated.
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
      root = hydrateRoot(container, hole());

      await chooseAsBrowser("rent-desc");

      await vi.waitFor(() => expect(router.push).toHaveBeenCalled());
      expect(router.push.mock.calls).toEqual([["/?sort=rent-desc", { scroll: false }]]);
      expect(sortSelect().value).toBe("rent-desc");
    });

    it("homeSortForm_serverHtml_disabledUntilHydrated: no choice is taken that nothing would answer", async () => {
      expect(sortSelect().disabled).toBe(true);

      // React reports an attribute that differs on the console, a text or an element that differs as a recoverable error.
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const onRecoverableError = vi.fn();
      await act(async () => {
        root = hydrateRoot(container, hole(), { onRecoverableError });
      });

      expect(sortSelect().disabled).toBe(false);
      expect(sortSelect().value).toBe("");
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    });
  });
});
