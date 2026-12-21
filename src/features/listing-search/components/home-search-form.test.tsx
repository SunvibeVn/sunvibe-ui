import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../services/province-wards-api", () => ({ readChosenProvinceWards: vi.fn() }));

import messages from "@/i18n/messages/vi.json";

import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA } from "../lib/search-place.test-support";
import { readChosenProvinceWards } from "../services/province-wards-api";
import type { CatalogResult, PublicWard } from "../types";

import { HomeSearchForm } from "./home-search-form";

// The home place form (listing-search E07-S8 spec 3.6; US-10 AC-4, BR-12, E-26; E07S8-D14, D18, P14, P18; S8-AC-32,
// AC-33, AC-35): one labelled form, "Tỉnh/thành" and "Xã/phường" (disabled until a province is chosen), "Tìm kiếm",
// nothing else; with several provinces the browser reads the chosen one's wards, and a failed read or a province with
// no ward leaves no ward field and no message. "Tìm kiếm" opens the canonical address of the place by `router.push`.
function inVietnamese(node: ReactNode) {
  return (
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      {node}
    </NextIntlClientProvider>
  );
}

const ok = (items: PublicWard[]): CatalogResult<PublicWard> => ({ kind: "ok", items });

function form(): HTMLFormElement {
  return screen.getByRole("form", { name: "Tìm tin cho thuê theo nơi" }) as HTMLFormElement;
}
function provinceSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Tỉnh/thành" }) as HTMLSelectElement;
}
function wardSelect(): HTMLSelectElement | null {
  return screen.queryByRole("combobox", { name: "Xã/phường" }) as HTMLSelectElement | null;
}
const optionTexts = (select: HTMLSelectElement | null) => Array.from(select?.options ?? [], (option) => option.textContent);

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    fireEvent.change(select, { target: { value } });
  });
}

async function search() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" }));
  });
}

describe("HomeSearchForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
    vi.mocked(readChosenProvinceWards).mockReset();
  });

  it("homeSearchForm_fieldsAndButton_noOtherControl", () => {
    const several = render(inVietnamese(<HomeSearchForm provinces={[DA_NANG, HA_NOI]} chosen={null} />));

    const box = form();
    expect(optionTexts(provinceSelect())).toEqual(["Chọn tỉnh/thành", "Đà Nẵng", "Hà Nội"]);
    expect(provinceSelect().value).toBe("");
    const ward = wardSelect();
    expect(optionTexts(ward)).toEqual(["Chọn xã/phường"]);
    expect(ward?.matches(":disabled")).toBe(true);
    const button = within(box).getByRole("button", { name: "Tìm kiếm" });
    expect(button.getAttribute("type")).toBe("submit");
    // Two fields and the button, nothing else: no other control, heading or paragraph, no search or combobox role.
    expect(Array.from(box.querySelectorAll("input, select, textarea, button"), (control) => control.tagName)).toEqual([
      "SELECT",
      "SELECT",
      "BUTTON",
    ]);
    expect(box.querySelector("h1, h2, h3, h4, h5, h6, p, [role=search], [role=combobox], a")).toBeNull();
    // The 16 px font of the shared controls below `sm`, and a 52 px field (54 px from 760 px).
    for (const select of box.querySelectorAll("select")) {
      expect(select.className).toContain("text-body");
      expect(select.className).toContain("sm:text-small");
      expect(select.className).toContain("min-h-13");
    }
    // The form posts nowhere: its action is the client function, never `/`.
    expect(box.getAttribute("method")).toBeNull();
    expect(box.getAttribute("action") ?? "").not.toBe("/");
    several.unmount();

    // One province: it is chosen, and its wards (read on the server) fill the ward field.
    render(inVietnamese(<HomeSearchForm provinces={[DA_NANG]} chosen={{ province: "48", wards: [SON_TRA, HOA_VANG] }} />));
    expect(provinceSelect().value).toBe("48");
    expect(optionTexts(wardSelect())).toEqual(["Chọn xã/phường", "Phường Sơn Trà", "Xã Hòa Vang"]);
    expect(wardSelect()?.matches(":disabled")).toBe(false);
    expect(readChosenProvinceWards).not.toHaveBeenCalled();
  });

  it("homeSearchForm_submit_canonicalTarget", async () => {
    const one = render(inVietnamese(<HomeSearchForm provinces={[DA_NANG]} chosen={{ province: "48", wards: [HAI_CHAU, SON_TRA] }} />));
    await choose(wardSelect() as HTMLSelectElement, "20242");
    await search();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20242"]]);
    one.unmount();

    // The province only: its page.
    router.push.mockReset();
    const provinceOnly = render(inVietnamese(<HomeSearchForm provinces={[DA_NANG]} chosen={{ province: "48", wards: [HAI_CHAU] }} />));
    await search();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48"]]);
    provinceOnly.unmount();

    // Nothing chosen: the search page without a filter.
    router.push.mockReset();
    render(inVietnamese(<HomeSearchForm provinces={[DA_NANG, HA_NOI]} chosen={null} />));
    await search();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term"]]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("homeSearchForm_wardReadFails_noWardFieldProvinceSearch", async () => {
    vi.mocked(readChosenProvinceWards).mockResolvedValue({ kind: "failed" });
    const { container } = render(inVietnamese(<HomeSearchForm provinces={[DA_NANG, HA_NOI]} chosen={null} />));

    await choose(provinceSelect(), "01");

    expect(vi.mocked(readChosenProvinceWards).mock.calls).toEqual([["01"]]);
    expect(wardSelect()).toBeNull();
    expect(container.querySelectorAll("select")).toHaveLength(1);
    // No message and no empty field: the form keeps "Tỉnh/thành" and "Tìm kiếm" (E-26).
    expect(form().textContent?.trim()).toBe(`Tỉnh/thànhChọn tỉnh/thànhĐà NẵngHà NộiTìm kiếm`);
    expect(container.querySelector("[role=alert], [aria-live]")).toBeNull();
    await search();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=01"]]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("homeSearchForm_provinceWithoutWards_noWardField", async () => {
    vi.mocked(readChosenProvinceWards).mockResolvedValue(ok([]));
    render(inVietnamese(<HomeSearchForm provinces={[DA_NANG, HA_NOI]} chosen={null} />));

    await choose(provinceSelect(), "48");

    expect(wardSelect()).toBeNull();
    expect(screen.getByRole("button", { name: "Tìm kiếm" })).toBeTruthy();
  });

  it("homeSearchForm_otherProvinceChosen_readsAgainShowsWards", async () => {
    vi.mocked(readChosenProvinceWards).mockImplementation(async (code) =>
      code === "48" ? ok([SON_TRA, HAI_CHAU]) : { kind: "failed" },
    );
    render(inVietnamese(<HomeSearchForm provinces={[DA_NANG, HA_NOI]} chosen={null} />));

    await choose(provinceSelect(), "01");
    expect(wardSelect()).toBeNull();

    await choose(provinceSelect(), "48");
    expect(optionTexts(wardSelect())).toEqual(["Chọn xã/phường", "Phường Sơn Trà", "Phường Hải Châu"]);
    expect(wardSelect()?.matches(":disabled")).toBe(false);
    expect(vi.mocked(readChosenProvinceWards).mock.calls).toEqual([["01"], ["48"]]);

    await choose(wardSelect() as HTMLSelectElement, "20194");
    await search();
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20194"]]);

    // Back to no province: the ward field stays, disabled, with no ward.
    await choose(provinceSelect(), "");
    expect(optionTexts(wardSelect())).toEqual(["Chọn xã/phường"]);
    expect(wardSelect()?.matches(":disabled")).toBe(true);
  });
});
