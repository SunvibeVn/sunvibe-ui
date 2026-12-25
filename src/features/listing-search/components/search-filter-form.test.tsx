import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { type ReactNode, Suspense, use, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppliedSearch } from "../lib/search-page-flow";

// The router is replaced; inside the provider its `push` opens a step of the test's own page part (spec 7.8).
const { router, page } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  page: { show: (() => {}) as (answer: Promise<AppliedSearch>) => void },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import messages from "@/i18n/messages/vi.json";

import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA, appliedOf } from "../lib/search-place.test-support";
import type { PublicWard } from "../types";

import { chooseAsBrowser, openServerHtml, typeAsBrowser } from "./early-choice.test-support";
import { SearchFilterForm } from "./search-filter-form";
import { SearchTargetProvider } from "./search-target-provider";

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

  // listing-search E07-S9 spec 3.7 points 1, 2 (US-3, BR-3, BR-6; E07S9-P9; S9-AC-10 to S9-AC-12): the price group after the
  // wards, its applied value with dot groups, and the typed amounts sent by "Áp dụng" and by a change of province.
  it("searchFilterForm_rentFields_appliedShownAndSent", async () => {
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA], rentFrom: 5_000_000, order: "rent-asc", page: 3 });
    const { unmount } = render(
      inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[HOA_VANG, SON_TRA, HAI_CHAU]} applied={applied} />),
    );

    const group = screen.getByRole("group", { name: "Giá thuê mỗi tháng, chưa gồm phí bắt buộc khác" });
    expect(Boolean(screen.getByRole("group", { name: "Xã/phường" }).compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    const from = within(group).getByRole("textbox", { name: "Từ" }) as HTMLInputElement;
    const to = within(group).getByRole("textbox", { name: "Đến" }) as HTMLInputElement;
    expect([from.value, to.value]).toEqual(["5.000.000", ""]);
    for (const [field, name] of [[from, "rentFrom"], [to, "rentTo"]] as const) {
      expect(field.type).toBe("text");
      expect(field.inputMode).toBe("numeric");
      expect(field.name).toBe(name);
    }
    // No suggested ranges: the two fields are the group's only controls.
    expect(group.querySelectorAll("input, select, button")).toHaveLength(2);

    fireEvent.change(to, { target: { value: "8.000.000" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    });
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20242&rent-from=5000000&rent-to=8000000&sort=rent-asc"]]);
    unmount();

    // A change of province searches at once with the typed amounts; a text that is no amount is left out.
    router.push.mockReset();
    render(inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={[HOA_VANG, SON_TRA, HAI_CHAU]} applied={applied} />));
    fireEvent.change(screen.getByRole("textbox", { name: "Từ" }), { target: { value: "2 000 000" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Đến" }), { target: { value: "9tr" } });
    await act(async () => {
      fireEvent.change(provinceSelect(), { target: { value: "01" } });
    });
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=01&rent-from=2000000&sort=rent-asc"]]);
  });

  // spec 3.7 ("The two amounts take the applied values again ... whenever the applied address changes (Back, a chip)").
  it("searchFilterForm_addressChanges_rentFieldsTakeAppliedValues", () => {
    const form = (rentFrom: number | null, rentTo: number | null) =>
      inVietnamese(
        <SearchFilterForm
          provinces={[DA_NANG]}
          provinceWards={[HAI_CHAU]}
          applied={appliedOf({ province: DA_NANG, rentFrom, rentTo })}
        />,
      );
    const fields = () =>
      [screen.getByRole("textbox", { name: "Từ" }), screen.getByRole("textbox", { name: "Đến" })].map(
        (field) => (field as HTMLInputElement).value,
      );
    const { rerender } = render(form(2_000_000, 4_000_000));
    fireEvent.change(screen.getByRole("textbox", { name: "Từ" }), { target: { value: "7000000" } });
    expect(fields()).toEqual(["7000000", "4.000.000"]);

    // Back to a search with other rents.
    rerender(form(5_000_000, null));
    expect(fields()).toEqual(["5.000.000", ""]);

    // The rent's chip: no rent applied.
    fireEvent.change(screen.getByRole("textbox", { name: "Đến" }), { target: { value: "9.000.000" } });
    rerender(form(null, null));
    expect(fields()).toEqual(["", ""]);
  });

  // spec 3.7 ("The two amounts take the applied values again at the same moment, when the answer to a search sent from
  // the page shows"): an answer whose applied address is the one from before still sets both fields.
  it("searchFilterForm_answerShows_rentFieldsTakeAppliedValues", async () => {
    /** The form in the provider, over the applied search of the last answer; a step waits until the test answers it. */
    function Page({ first }: { first: AppliedSearch }) {
      const [step, setStep] = useState<Promise<AppliedSearch> | null>(null);
      useEffect(() => {
        page.show = setStep;
      }, []);
      const applied = step === null ? first : use(step);
      return <SearchFilterForm provinces={[DA_NANG]} provinceWards={[HAI_CHAU]} applied={applied} />;
    }
    const answers: Array<(applied: AppliedSearch) => void> = [];
    router.push.mockImplementation(() => {
      page.show(
        new Promise<AppliedSearch>((resolve) => {
          answers.push(resolve);
        }),
      );
    });
    const open = (first: AppliedSearch) =>
      render(
        inVietnamese(
          <SearchTargetProvider>
            <Suspense fallback={null}>
              <Page first={first} />
            </Suspense>
          </SearchTargetProvider>,
        ),
      );
    const fields = () =>
      [screen.getByRole("textbox", { name: "Từ" }), screen.getByRole("textbox", { name: "Đến" })].map(
        (field) => (field as HTMLInputElement).value,
      );
    const apply = async () => {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
      });
    };

    // An inverted pair: sent, and the answer applies the address of before, without rents.
    const { unmount } = open(appliedOf({ province: DA_NANG }));
    fireEvent.change(screen.getByRole("textbox", { name: "Từ" }), { target: { value: "9.000.000" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Đến" }), { target: { value: "1.000.000" } });
    await apply();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&rent-from=9000000&rent-to=1000000"]]);
    // While the step waits, the fields keep what was typed.
    expect(fields()).toEqual(["9.000.000", "1.000.000"]);
    await act(async () => {
      answers[0](appliedOf({ province: DA_NANG }));
    });
    expect(fields()).toEqual(["", ""]);
    unmount();

    // A text that is no amount: left out, so the address sent and the one applied are those of before.
    router.push.mockClear();
    open(appliedOf({ province: DA_NANG, rentTo: 4_000_000 }));
    fireEvent.change(screen.getByRole("textbox", { name: "Từ" }), { target: { value: "5tr" } });
    await apply();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&rent-to=4000000"]]);
    expect(fields()).toEqual(["5tr", "4.000.000"]);
    await act(async () => {
      answers[1](appliedOf({ province: DA_NANG, rentTo: 4_000_000 }));
    });
    expect(fields()).toEqual(["", "4.000.000"]);
  });

  // spec 3.7, the second small repair (SV-391 item 6): a ward list longer than its box opens scrolled to the first checked
  // ward, without moving the page.
  it("searchFilterForm_checkedWardBelowEdge_boxScrolledToIt", () => {
    const ROW = 44;
    const BOX = 288;
    // jsdom lays nothing out: each row of the box is 44 px high at its place in the list, the box shows 288 px.
    const spies = [
      vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
        const row = this.tagName === "LI" ? this : null;
        return row?.parentElement ? [...row.parentElement.children].indexOf(row) * ROW : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.tagName === "LI" ? ROW : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        return this.tagName === "UL" ? BOX : 0;
      }),
    ];
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      // The tenth ward of twelve, below the box's edge (row 9 ends at 440 px).
      const { unmount } = render(
        inVietnamese(
          <SearchFilterForm provinces={[DA_NANG]} provinceWards={TWELVE} applied={appliedOf({ province: DA_NANG, wards: [TWELVE[9], TWELVE[11]] })} />,
        ),
      );
      const box = screen.getByRole("checkbox", { name: "Đặc khu Số 6" }).closest("ul") as HTMLUListElement;
      expect(box.scrollTop).toBe(9 * ROW);
      unmount();

      // A checked ward in the first rows: the box stays at its top.
      render(
        inVietnamese(<SearchFilterForm provinces={[DA_NANG]} provinceWards={TWELVE} applied={appliedOf({ province: DA_NANG, wards: [TWELVE[2], TWELVE[10]] })} />),
      );
      expect((screen.getByRole("checkbox", { name: "Phường Hải Châu" }).closest("ul") as HTMLUListElement).scrollTop).toBe(0);
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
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

  it("searchFilterForm_applyPressedAsTheSearchEnds_focusBackOnApply: pressed again in the moment the button is enabled, before the passive effects (useEffect) of that render ran", async () => {
    const answers: Array<() => void> = [];
    const applied = appliedOf({ province: DA_NANG });
    function Page() {
      const [step, setStep] = useState<Promise<AppliedSearch> | null>(null);
      useEffect(() => {
        page.show = setStep;
      }, []);
      return <SearchFilterForm provinces={[DA_NANG]} provinceWards={[HAI_CHAU]} applied={step === null ? applied : use(step)} />;
    }
    router.push.mockImplementation(() => page.show(new Promise<AppliedSearch>((resolve) => answers.push(() => resolve(applied)))));
    render(
      inVietnamese(
        <SearchTargetProvider>
          <Suspense fallback={null}>
            <Page />
          </Suspense>
        </SearchTargetProvider>,
      ),
    );
    const apply = screen.getByRole("button", { name: "Áp dụng" }) as HTMLButtonElement;
    // Outside `act` React runs its passive effects in a later task, as in a browser; the observer runs right after the commit.
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    // A browser takes the focus from a button once it is disabled; jsdom does not, and ignores `blur` on it.
    const loseFocus = () => {
      const other = document.body.appendChild(document.createElement("input"));
      other.focus();
      other.remove();
    };
    let pressed = false;
    const observer = new MutationObserver(() => {
      if (apply.disabled && document.activeElement === apply) loseFocus();
      if (apply.disabled || pressed) return;
      pressed = true;
      apply.focus();
      apply.click();
    });
    observer.observe(apply, { attributes: true });
    try {
      apply.focus();
      apply.click();
      await vi.waitFor(() => expect([answers.length, apply.disabled]).toEqual([1, true]));
      answers[0]();
      await vi.waitFor(() => expect([answers.length, apply.disabled]).toEqual([2, true]));
      expect(pressed).toBe(true);
      answers[1]();
      await vi.waitFor(() => expect(apply.disabled).toBe(false));
      await vi.waitFor(() => expect(document.activeElement).toBe(apply));
    } finally {
      observer.disconnect();
      vi.unstubAllGlobals();
    }
  });

  // listing-search E07S9-D7, clarification 2026-12-24.
  describe("a choice made before the page's scripts ran", () => {
    const open = (applied: AppliedSearch, provinceWards: PublicWard[] = [HOA_VANG, SON_TRA, HAI_CHAU]) =>
      openServerHtml(() => inVietnamese(<SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={provinceWards} applied={applied} />));
    const ward = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
    const amount = (name: "Từ" | "Đến") => screen.getByRole("textbox", { name }) as HTMLInputElement;
    const apply = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
      });

    it("searchFilterForm_wardsAndRentBeforeScripts_keptForApply", async () => {
      const opened = open(appliedOf({ province: DA_NANG, wards: [SON_TRA], rentTo: 8_000_000, order: "rent-asc" }));

      ward("Phường Hải Châu").click();
      ward("Phường Sơn Trà").click();
      typeAsBrowser(amount("Từ"), "5000000");
      await opened.hydrate();
      // Nothing is searched before "Áp dụng".
      expect(router.push).not.toHaveBeenCalled();

      // Another choice renders the form again: the early ones stay.
      fireEvent.click(ward("Xã Hòa Vang"));
      expect(boxes().map((box) => box.checked)).toEqual([true, false, true]);
      expect([amount("Từ").value, amount("Đến").value]).toEqual(["5000000", "8.000.000"]);
      await apply();
      expect(router.push.mock.calls).toEqual([
        ["/rentals/long-term?province=48&ward=20194&ward=20308&rent-from=5000000&rent-to=8000000&sort=rent-asc"],
      ]);
    });

    it("searchFilterForm_provinceBeforeScripts_searchesOnceWithoutWards", async () => {
      const opened = open(appliedOf({ province: DA_NANG, order: "rent-asc", page: 2 }));

      ward("Phường Hải Châu").click();
      typeAsBrowser(amount("Từ"), "5000000");
      chooseAsBrowser(provinceSelect(), "01");
      await opened.hydrate();

      // As a change of province later on: at once, with the typed amounts and without the wards of the other province.
      expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=01&rent-from=5000000&sort=rent-asc"]]);
      expect(provinceSelect().value).toBe("01");
      expect(amount("Từ").value).toBe("5000000");
    });

    it("searchFilterForm_provinceWhileHydrating_searchesOnce: the choice itself starts the hydration", async () => {
      const opened = open(appliedOf({}));

      opened.startHydration();
      chooseAsBrowser(provinceSelect(), "48");

      await vi.waitFor(() => expect(router.push).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48"]]);
      expect(provinceSelect().value).toBe("48");
    });

    it("searchFilterForm_wardWhileHydrating_countedOnce: the press itself starts the hydration", async () => {
      const opened = open(appliedOf({ province: DA_NANG }), TWELVE);

      opened.startHydration();
      ward("Phường Hải Châu").click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      vi.unstubAllGlobals();

      expect(ward("Phường Hải Châu").checked).toBe(true);
      // Nine more wards make ten: only then are the other two disabled.
      const others = boxes().filter((box) => !box.checked);
      for (const box of others.slice(0, 8)) fireEvent.click(box);
      expect(boxes().filter((box) => box.disabled)).toHaveLength(0);
      fireEvent.click(others[8]);
      expect(boxes().filter((box) => box.disabled)).toHaveLength(2);
    });

    it("searchFilterForm_twelveWardsBeforeScripts_firstTenKept", async () => {
      const opened = open(appliedOf({ province: DA_NANG }), TWELVE);

      for (const box of boxes()) box.click();
      await opened.hydrate();

      // The ten that "Áp dụng" sends (BR-6), so none drops out without a word later.
      expect(boxes().map((box) => box.checked)).toEqual(TWELVE.map((_, index) => index < 10));
      expect(boxes().map((box) => box.disabled)).toEqual(TWELVE.map((_, index) => index >= 10));
    });

    it("searchFilterForm_noEarlyChoice_noSearch", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const opened = open(appliedOf({ province: DA_NANG, wards: [HAI_CHAU, SON_TRA], rentFrom: 5_000_000 }));

      await opened.hydrate();

      expect(router.push).not.toHaveBeenCalled();
      expect(boxes().map((box) => box.checked)).toEqual([false, true, true]);
      // The browser restores no value here on Back or a reload: the address says the search.
      expect(provinceSelect().form?.getAttribute("autocomplete")).toBe("off");
      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });
  });
});
