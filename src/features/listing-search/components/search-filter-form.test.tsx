import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import messages from "@/i18n/messages/vi.json";

import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA, appliedOf } from "../lib/search-place.test-support";
import type { PublicWard } from "../types";

import { SearchFilterForm } from "./search-filter-form";

// The filter panel's form (listing-search E07-S8 spec 3.4 item 3, 6.3, 6.4; BR-3, BR-6, US-2 AC-1, AC-4; E07S8-P14,
// P18; S8-AC-13): "Tỉnh/thành" with "Mọi tỉnh/thành" first; the applied province's wards as checkboxes "{kind} {name}"
// in the catalog's order with the hint, ten checked disabling the rest; without a province the sentence and no
// checkbox; "Áp dụng". Each search is a `router.push`, never a `replace`.
const NEED_PROVINCE = "Chọn tỉnh/thành trước để chọn xã/phường.";
const HINT = "Chọn tối đa 10 xã/phường.";
/** A ward name of 60 characters: long Vietnamese names wrap inside the column. */
const LONG_NAME = "Hòa Phong Thượng Đông Nam Bắc Trung Tây Nguyên Hải Sơn Quang";

function inVietnamese(node: ReactNode) {
  return (
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      {node}
    </NextIntlClientProvider>
  );
}

/** Twelve wards in the catalog's order (not the codes' order), the fourth with the long name. */
const TWELVE: PublicWard[] = [
  HOA_VANG,
  SON_TRA,
  HAI_CHAU,
  { code: "20100", name: LONG_NAME, type: "WARD" },
  ...Array.from({ length: 8 }, (_, index): PublicWard => ({ code: `2090${index}`, name: `Số ${index + 1}`, type: "SPECIAL_ZONE" })),
];

function provinceSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Tỉnh/thành" }) as HTMLSelectElement;
}

function boxes(): HTMLInputElement[] {
  return screen.queryAllByRole("checkbox") as HTMLInputElement[];
}

describe("SearchFilterForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("searchFilterForm_noProvince_sentenceNoCheckbox", () => {
    render(inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[]} applied={appliedOf()} />));

    const select = provinceSelect();
    expect(Array.from(select.options, (option) => [option.value, option.textContent])).toEqual([
      ["", "Mọi tỉnh/thành"],
      ["48", "Đà Nẵng"],
      ["01", "Hà Nội"],
    ]);
    expect(select.value).toBe("");
    const group = screen.getByRole("group", { name: "Xã/phường" });
    const sentence = within(group).getByText(NEED_PROVINCE);
    expect(sentence.textContent?.trim()).toBe(NEED_PROVINCE);
    expect(boxes()).toHaveLength(0);
    expect(screen.queryByText(HINT)).toBeNull();
    const apply = screen.getByRole("button", { name: "Áp dụng" });
    expect(apply.getAttribute("type")).toBe("submit");
    // The shared select's 16 px below `sm` and its 44 px target on phones.
    expect(select.className).toContain("text-body");
    expect(select.className).toContain("py-3");
  });

  it("searchFilterForm_province_wardsInCatalogOrderTenThenDisabled", () => {
    const checked = TWELVE.slice(0, 10);
    render(
      inVietnamese(
        <SearchFilterForm provinces={[DA_NANG]} provinceWards={TWELVE} applied={appliedOf({ province: DA_NANG, wards: checked })} />,
      ),
    );

    expect(provinceSelect().value).toBe("48");
    const group = screen.getByRole("group", { name: "Xã/phường" });
    expect(within(group).getByText(HINT).textContent?.trim()).toBe(HINT);
    expect(within(group).queryByText(NEED_PROVINCE)).toBeNull();
    const labels = boxes().map((box) => box.closest("label")?.textContent?.trim());
    expect(labels).toEqual([
      "Xã Hòa Vang",
      "Phường Sơn Trà",
      "Phường Hải Châu",
      `Phường ${LONG_NAME}`,
      ...Array.from({ length: 8 }, (_, index) => `Đặc khu Số ${index + 1}`),
    ]);
    // The long name wraps inside its row; each row is a 44 px target.
    expect(LONG_NAME).toHaveLength(60);
    const long = screen.getByRole("checkbox", { name: `Phường ${LONG_NAME}` });
    expect(long.closest("label")?.className).toContain("break-words");
    expect(long.closest("label")?.className).toContain("min-h-11");
    // Ten checked: the other two are disabled, the checked ones are not.
    expect(boxes().map((box) => [box.checked, box.matches(":disabled")])).toEqual([
      ...Array.from({ length: 10 }, () => [true, false]),
      [false, true],
      [false, true],
    ]);

    // One unchecked: every box can be chosen again; a tenth checked disables the rest again.
    act(() => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Phường Sơn Trà" }));
    });
    expect(boxes().every((box) => !box.matches(":disabled"))).toBe(true);
    act(() => {
      fireEvent.click(boxes()[11]);
    });
    expect(boxes().filter((box) => box.matches(":disabled")).map((box) => box.value)).toEqual(["20242", "20906"]);
  });

  it("searchFilterForm_apply_navigatesCanonicalKeepsOrder", async () => {
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA], order: "rent-desc", page: 4 });
    render(inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[HOA_VANG, SON_TRA, HAI_CHAU]} applied={applied} />));

    fireEvent.click(screen.getByRole("checkbox", { name: "Phường Hải Châu" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    });

    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20194&ward=20242&sort=rent-desc"]]);
    expect(router.replace).not.toHaveBeenCalled();
    // The form keeps what was chosen while the next page opens.
    expect(boxes().map((box) => box.checked)).toEqual([false, true, true]);
  });

  it("searchFilterForm_provinceChange_navigatesWithoutWards", async () => {
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA, HAI_CHAU], order: "rent-asc", page: 2 });
    const { unmount } = render(
      inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[HOA_VANG, SON_TRA, HAI_CHAU]} applied={applied} />),
    );

    await act(async () => {
      fireEvent.change(provinceSelect(), { target: { value: "01" } });
    });

    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=01&sort=rent-asc"]]);
    expect(router.replace).not.toHaveBeenCalled();
    expect(provinceSelect().value).toBe("01");
    unmount();

    // "Mọi tỉnh/thành": every filter off, the order kept.
    router.push.mockReset();
    render(inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[HOA_VANG, SON_TRA, HAI_CHAU]} applied={applied} />));
    await act(async () => {
      fireEvent.change(provinceSelect(), { target: { value: "" } });
    });
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?sort=rent-asc"]]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("searchFilterForm_focusLostWhileSearching_backOnApply", async () => {
    // "Áp dụng" is disabled while its search opens, and a browser takes the focus from a disabled button (E07S8-D24).
    router.push.mockImplementation(() => (document.activeElement as HTMLElement).blur());
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA] });
    render(inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[SON_TRA, HAI_CHAU]} applied={applied} />));
    const apply = screen.getByRole("button", { name: "Áp dụng" });

    await act(async () => {
      apply.focus();
      fireEvent.click(apply);
    });

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(apply);
  });

  it("searchFilterForm_focusMovedWhileSearching_staysThere", async () => {
    // The visitor moved on while the search opened: the focus is theirs.
    router.push.mockImplementation(() => provinceSelect().focus());
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA] });
    render(inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[SON_TRA, HAI_CHAU]} applied={applied} />));
    const apply = screen.getByRole("button", { name: "Áp dụng" });

    await act(async () => {
      apply.focus();
      fireEvent.click(apply);
    });

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(provinceSelect());
  });
});
