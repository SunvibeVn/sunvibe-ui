import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import messages from "@/i18n/messages/vi.json";

import { DA_NANG, HAI_CHAU, SON_TRA, appliedOf } from "../lib/search-place.test-support";

import { chooseAsBrowser, openServerHtml } from "./early-choice.test-support";
import { SearchSortForm } from "./search-sort-form";

// The order form "Xếp theo" (listing-search E07-S8 spec 3.4 item 5, 6.4; BR-4, US-5 AC-1, US-6 AC-2; E07S8-P14, P18):
// the three orders, the one in use selected; a change opens page 1 of the same filters in that order, by `router.push`
// so that Back returns to the previous search.
const NAMES = ["Ngày xác nhận gần nhất", "Giá thấp đến cao", "Giá cao đến thấp"];

function inVietnamese(node: ReactNode) {
  return (
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      {node}
    </NextIntlClientProvider>
  );
}

function orderSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Xếp theo" }) as HTMLSelectElement;
}

describe("SearchSortForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("searchSortForm_orderInUseSelected_threeNames", () => {
    for (const [order, name] of [["latest", NAMES[0]], ["rent-asc", NAMES[1]], ["rent-desc", NAMES[2]]] as const) {
      const { unmount } = render(inVietnamese(<SearchSortForm applied={appliedOf({ order })} />));

      const select = orderSelect();
      expect(Array.from(select.options, (option) => option.textContent)).toEqual(NAMES);
      expect(select.selectedOptions[0]?.textContent, order).toBe(name);
      // The shared control's look: 16 px below `sm`, a 44 px target on phones.
      expect(select.className).toContain("text-body");
      expect(select.className).toContain("py-3");
      expect(screen.queryByRole("button")).toBeNull();
      unmount();
    }
    expect(router.push).not.toHaveBeenCalled();
  });

  it("searchSortForm_change_navigatesPageOneSameFilters", async () => {
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA, HAI_CHAU], order: "latest", page: 3 });
    render(inVietnamese(<SearchSortForm applied={applied} />));

    await act(async () => {
      fireEvent.change(orderSelect(), { target: { value: "rent-asc" } });
    });

    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20194&ward=20242&sort=rent-asc"]]);
    expect(router.replace).not.toHaveBeenCalled();
    expect(orderSelect().selectedOptions[0]?.textContent).toBe(NAMES[1]);
  });

  // listing-search E07-S9 spec 3.7 ("A sort takes the applied search"): the two rents ride as hidden fields, with or
  // without a province, so the new order keeps them.
  it("searchSortForm_rentOnly_addressKeepsTheRents", async () => {
    const { container, unmount } = render(
      inVietnamese(<SearchSortForm applied={appliedOf({ rentFrom: 5_000_000, rentTo: 8_000_000, page: 4 })} />),
    );

    await act(async () => {
      fireEvent.change(orderSelect(), { target: { value: "rent-asc" } });
    });

    expect(router.push.mock.calls).toEqual([["/rentals/long-term?rent-from=5000000&rent-to=8000000&sort=rent-asc"]]);
    expect(container.querySelectorAll('input[type="hidden"][name^="rent"]')).toHaveLength(2);
    unmount();

    // One end, with a place; a rent of 0 is a value.
    router.push.mockReset();
    render(inVietnamese(<SearchSortForm applied={appliedOf({ province: DA_NANG, wards: [HAI_CHAU], rentFrom: 0 })} />));
    await act(async () => {
      fireEvent.change(orderSelect(), { target: { value: "rent-desc" } });
    });
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20194&rent-from=0&sort=rent-desc"]]);
  });

  it("searchSortForm_change_backToDefault_noSortKey", async () => {
    render(inVietnamese(<SearchSortForm applied={appliedOf({ order: "rent-desc", page: 7 })} />));

    await act(async () => {
      fireEvent.change(orderSelect(), { target: { value: "" } });
    });

    expect(router.push.mock.calls).toEqual([["/rentals/long-term"]]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("searchSortForm_choiceBeforeScripts_sortsOnce", async () => {
    const applied = appliedOf({ province: DA_NANG, wards: [HAI_CHAU], rentFrom: 5_000_000, page: 3 });
    const opened = openServerHtml(() => inVietnamese(<SearchSortForm applied={applied} />));

    chooseAsBrowser(orderSelect(), "rent-desc");
    await opened.hydrate();

    expect(router.push.mock.calls).toEqual([["/rentals/long-term?province=48&ward=20194&rent-from=5000000&sort=rent-desc"]]);
    expect(orderSelect().value).toBe("rent-desc");
  });

  it("searchSortForm_choiceWhileHydrating_sortsOnce: the choice itself starts the hydration", async () => {
    const opened = openServerHtml(() => inVietnamese(<SearchSortForm applied={appliedOf({ order: "latest" })} />));

    opened.startHydration();
    chooseAsBrowser(orderSelect(), "rent-desc");

    await vi.waitFor(() => expect(router.push).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(router.push.mock.calls).toEqual([["/rentals/long-term?sort=rent-desc"]]);
    expect(orderSelect().value).toBe("rent-desc");
  });

  it("searchSortForm_noEarlyChoice_noSearch", async () => {
    const opened = openServerHtml(() => inVietnamese(<SearchSortForm applied={appliedOf({ order: "rent-asc" })} />));

    await opened.hydrate();

    expect(router.push).not.toHaveBeenCalled();
    expect(orderSelect().value).toBe("rent-asc");
    // The browser restores no value here on Back or a reload: the address says the order.
    expect(orderSelect().form?.getAttribute("autocomplete")).toBe("off");
  });
});
