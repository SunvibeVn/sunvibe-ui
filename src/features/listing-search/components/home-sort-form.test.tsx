import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { HOME_SORT_ID, type HomeSearch } from "../lib/home-search-state";

import { HomeSortForm } from "./home-sort-form";
import { inHomePage } from "./home-search.test-support";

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
});
