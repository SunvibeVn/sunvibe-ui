import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import type { HomeSearch } from "../lib/home-search-state";

import { chooseAsBrowser, openServerHtml } from "./early-choice.test-support";
import { HomeSearchForm } from "./home-search-form";
import { ONE_PROVINCE_AREAS, TWO_PROVINCE_AREAS, inHomePage } from "./home-search.test-support";
import { HomeSortForm } from "./home-sort-form";
import { HomeSummaryProvider } from "./home-summary-provider";

// The home form (listing-search E07-S9 spec 3.2, 6.3; US-10 AC-4, BR-3, BR-12, BR-20; E07S9-D9, D11, D14): one labelled
// form with the select "Khu vực", the select "Khoảng giá" and "Tìm kiếm", nothing else; the catalog's wards with their
// kind, one group a province when there are two or more; the four ranges; the applied values shown on opening.
const NOTHING: HomeSearch = { area: null, range: null, order: "latest", page: 1 };
const RANGES = ["Lựa chọn khoảng giá", "Dưới 5 triệu/tháng", "5 – 8 triệu/tháng", "8 – 12 triệu/tháng", "Trên 12 triệu/tháng"];

function form(): HTMLFormElement {
  return screen.getByRole("form", { name: "Tìm căn hộ cho thuê" }) as HTMLFormElement;
}
function areaSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Khu vực" }) as HTMLSelectElement;
}
function rangeSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Khoảng giá" }) as HTMLSelectElement;
}
const options = (select: HTMLSelectElement) => Array.from(select.options, (option) => [option.value, option.textContent]);

describe("HomeSearchForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("homeSearchForm_twoBoxesAndButton_noOtherControl", () => {
    render(inHomePage(<HomeSearchForm areas={ONE_PROVINCE_AREAS} applied={NOTHING} />));

    const box = form();
    expect(Array.from(box.querySelectorAll("input, select, textarea, button"), (control) => control.tagName)).toEqual([
      "SELECT",
      "SELECT",
      "BUTTON",
    ]);
    expect(box.contains(areaSelect()) && box.contains(rangeSelect())).toBe(true);
    const button = within(box).getByRole("button", { name: "Tìm kiếm" });
    expect(button.getAttribute("type")).toBe("submit");
    // No heading, paragraph, link or `role` in the form, and no address it posts to.
    expect(box.querySelector("h1, h2, h3, h4, h5, h6, p, a, [role]")).toBeNull();
    expect(box.getAttribute("method")).toBeNull();
    expect(box.getAttribute("action") ?? "").not.toMatch(/^(\/|https?:)/);

    // The prototype's measures (spec 6.3): 94.5 % of the section, at most 850.5 px; the fields side by side from 760 px;
    // the button under the box up to 900 px, in a 198.45 px column from 901 px; gap 10 px, 12 px from 760 px, 8 px on a
    // small phone; fields 52 px, 54 px from 760 px, 48 px on a small phone; 16 px text at every width.
    for (const token of ["w-[94.5%]", "max-w-[850.5px]", "gap-2.5", "tablet:gap-3", "compact:flex-row", "[@media(max-width:350px)_and_(max-height:650px)]:gap-2"]) {
      expect(box.className, token).toContain(token);
    }
    expect(button.parentElement?.className).toContain("compact:w-[198.45px]");
    for (const select of [areaSelect(), rangeSelect()]) {
      expect(select.className).toContain("text-body");
      expect(select.className).not.toMatch(/(^|\s)\S+:text-/);
      const field = select.parentElement as HTMLElement;
      for (const token of ["min-h-13", "tablet:min-h-[54px]", "[@media(max-width:350px)_and_(max-height:650px)]:min-h-12", "hover:bg-surface-muted"]) {
        expect(field.className, token).toContain(token);
      }
      // The field's icon 20 px (pin, then tag), its chevron 16 px, both hidden from assistive technology.
      const icons = Array.from(field.querySelectorAll("svg"), (icon) => [icon.getAttribute("width"), icon.getAttribute("aria-hidden")]);
      expect(icons).toEqual([
        ["20", "true"],
        ["16", "true"],
      ]);
    }
    expect(areaSelect().parentElement?.parentElement?.className).toContain("tablet:flex-row");
    expect(areaSelect().parentElement?.parentElement?.className).toContain("border-line-strong");
  });

  it("homeSearchForm_oneProvince_optionsInOrder", () => {
    const empty = render(inHomePage(<HomeSearchForm areas={ONE_PROVINCE_AREAS} applied={NOTHING} />));

    // Every ward of the catalog in its order with its kind, no group, no count.
    expect(options(areaSelect())).toEqual([
      ["", "Lựa chọn khu vực"],
      ["ward:20194", "Phường Hải Châu"],
      ["ward:20242", "Phường Sơn Trà"],
      ["ward:20308", "Xã Hòa Vang"],
    ]);
    expect(areaSelect().querySelector("optgroup")).toBeNull();
    expect(options(rangeSelect())).toEqual([
      ["", RANGES[0]],
      ["range1", RANGES[1]],
      ["range2", RANGES[2]],
      ["range3", RANGES[3]],
      ["range4", RANGES[4]],
    ]);
    // Nothing applied: the empty options.
    expect([areaSelect().value, rangeSelect().value]).toEqual(["", ""]);
    empty.unmount();

    // On opening, both boxes show the applied values.
    const applied: HomeSearch = { area: { kind: "ward", code: "20242", provinceCode: "48" }, range: "range3", order: "rent-asc", page: 4 };
    render(inHomePage(<HomeSearchForm areas={ONE_PROVINCE_AREAS} applied={applied} />));
    expect([areaSelect().value, rangeSelect().value]).toEqual(["ward:20242", "range3"]);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("homeSearchForm_twoProvinces_groups", () => {
    const applied: HomeSearch = { area: { kind: "province", code: "01", provinceCode: "01" }, range: null, order: "latest", page: 1 };
    render(inHomePage(<HomeSearchForm areas={TWO_PROVINCE_AREAS} applied={applied} />));

    const select = areaSelect();
    // The empty option first, outside the groups; then one group a province, "Cả {tỉnh/thành}" first, then its wards.
    expect(select.options[0]?.parentElement).toBe(select);
    expect(options(select)[0]).toEqual(["", "Lựa chọn khu vực"]);
    const groups = Array.from(select.querySelectorAll("optgroup"), (group) => [
      group.label,
      Array.from(group.querySelectorAll("option"), (option) => [option.value, option.textContent]),
    ]);
    expect(groups).toEqual([
      [
        "Đà Nẵng",
        [
          ["province:48", "Cả Đà Nẵng"],
          ["ward:20194", "Phường Hải Châu"],
          ["ward:20242", "Phường Sơn Trà"],
        ],
      ],
      [
        "Hà Nội",
        [
          ["province:01", "Cả Hà Nội"],
          ["ward:00004", "Phường Ba Đình"],
        ],
      ],
    ]);
    expect(select.value).toBe("province:01");
    expect(rangeSelect().value).toBe("");
  });

  // The home page's two parts in their Suspense holes: the form, and the block whose status sentence renders the form
  // again once the block is hydrated.
  const page = (applied: HomeSearch) => () =>
    inHomePage(
      <>
        <Suspense fallback={null}>
          <HomeSearchForm areas={ONE_PROVINCE_AREAS} applied={applied} />
        </Suspense>
        <Suspense fallback={null}>
          <HomeSummaryProvider summary="142 căn hộ. Trang 1 trên 8.">
            <HomeSortForm applied={applied} disabled={false} />
          </HomeSummaryProvider>
        </Suspense>
      </>,
    );
  const orderSelect = () => screen.getByRole("combobox", { name: "Sắp xếp:" }) as HTMLSelectElement;
  const search = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" })));

  it("homeSearchForm_choiceBeforeScripts_staysAndIsSearched", async () => {
    const opened = openServerHtml(page(NOTHING));

    chooseAsBrowser(areaSelect(), "ward:20194");
    chooseAsBrowser(rangeSelect(), "range2");
    await opened.hydrate();

    // The choice stands and nothing is searched until "Tìm kiếm".
    expect([areaSelect().value, rangeSelect().value]).toEqual(["ward:20194", "range2"]);
    expect(router.push).not.toHaveBeenCalled();
    await search();
    expect(router.push.mock.calls).toEqual([["/?ward=20194&rent-from=5000000&rent-to=7999999", { scroll: false }]]);
  });

  it("homeSearchForm_boxAndOrderBeforeScripts_sortsAndBoxStays", async () => {
    const opened = openServerHtml(page(NOTHING));

    chooseAsBrowser(orderSelect(), "rent-desc");
    chooseAsBrowser(rangeSelect(), "range2");
    await opened.hydrate();

    expect(router.push.mock.calls).toEqual([["/?sort=rent-desc", { scroll: false }]]);
    expect(rangeSelect().value).toBe("range2");
  });

  it("homeSearchForm_noEarlyChoice_appliedValues", async () => {
    const opened = openServerHtml(page({ area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range3", order: "latest", page: 1 }));

    await opened.hydrate();

    expect([areaSelect().value, rangeSelect().value]).toEqual(["ward:20194", "range3"]);
    expect(router.push).not.toHaveBeenCalled();
    // The browser restores no value here on Back or a reload: the address says the search.
    expect(form().getAttribute("autocomplete")).toBe("off");
  });
});
