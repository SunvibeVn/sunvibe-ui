import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DA_NANG, HAI_CHAU, HOA_VANG, appliedOf, s, t } from "../lib/search-place.test-support";

import { SearchChipList } from "./search-chip-list";

// The applied filters as chips (listing-search E07-S8 spec 3.4 item 4; US-6 AC-4; S8-AC-15): a province chip, a chip per
// ward "{kind} {name}", each a link to the same search without that filter at page 1 (removing the province removes its
// wards), and "Xóa mọi bộ lọc", which removes every filter and keeps the order.

/** Every link of the list as [visible text, accessible name, address]. */
function links(container: HTMLElement) {
  return Array.from(container.querySelectorAll("a"), (link) => [
    link.textContent?.trim(),
    link.getAttribute("aria-label") ?? link.textContent?.trim(),
    link.getAttribute("href"),
  ]);
}

describe("SearchChipList", () => {
  it("searchChipList_chips_removeLinksAndClearAll", () => {
    const applied = appliedOf({ province: DA_NANG, wards: [HOA_VANG, HAI_CHAU], order: "rent-asc", page: 3 });
    const { container } = render(<SearchChipList applied={applied} s={s} t={t} />);

    const list = screen.getByRole("list", { name: "Bộ lọc đang áp" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(links(container)).toEqual([
      ["Đà Nẵng", "Bỏ bộ lọc Đà Nẵng", "/rentals/long-term?sort=rent-asc"],
      ["Xã Hòa Vang", "Bỏ bộ lọc Xã Hòa Vang", "/rentals/long-term?province=48&ward=20194&sort=rent-asc"],
      ["Phường Hải Châu", "Bỏ bộ lọc Phường Hải Châu", "/rentals/long-term?province=48&ward=20308&sort=rent-asc"],
      ["Xóa mọi bộ lọc", "Xóa mọi bộ lọc", "/rentals/long-term?sort=rent-asc"],
    ]);
    expect(screen.getByRole("link", { name: "Bỏ bộ lọc Xã Hòa Vang" })).toBeTruthy();
    // "Xóa mọi bộ lọc" sits after the chips, outside their list.
    const clearAll = screen.getByRole("link", { name: "Xóa mọi bộ lọc" });
    expect(list.contains(clearAll)).toBe(false);
    expect(Boolean(list.compareDocumentPosition(clearAll) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // A 44 px target on phones and the design system's focus outline on every link.
    for (const link of container.querySelectorAll("a")) {
      expect(link.className).toContain("min-h-11");
      expect(link.className).toContain("focus-visible:outline-focus");
    }
  });

  it("searchChipList_provinceChip_removesItsWards", () => {
    const { container, unmount } = render(
      <SearchChipList applied={appliedOf({ province: DA_NANG, wards: [HAI_CHAU] })} s={s} t={t} />,
    );
    const province = screen.getByRole("link", { name: "Bỏ bộ lọc Đà Nẵng" });
    expect(province.getAttribute("href")).toBe("/rentals/long-term");
    expect(screen.getByRole("link", { name: "Bỏ bộ lọc Phường Hải Châu" }).getAttribute("href")).toBe(
      "/rentals/long-term?province=48",
    );
    expect(container.querySelectorAll("a")).toHaveLength(3);
    unmount();

    // No filter applied: no chip and no "Xóa mọi bộ lọc".
    const none = render(<SearchChipList applied={appliedOf({ order: "rent-desc", page: 2 })} s={s} t={t} />);
    expect(none.container.innerHTML).toBe("");
  });

  // listing-search E07-S9 spec 3.7 point 4 (US-6 AC-4; brief example 8): the rent chip after the wards; its link drops both
  // ends and keeps the place and the order, at page 1.
  it("searchChipList_rentChip_removeLinkKeepsPlaceAndOrder", () => {
    const forms: Array<[number | null, number | null, string]> = [
      [5_000_000, 8_000_000, "Giá từ 5.000.000 ₫ đến 8.000.000 ₫"],
      [5_000_000, null, "Giá từ 5.000.000 ₫"],
      [null, 2_000_000, "Giá đến 2.000.000 ₫"],
      [0, null, "Giá từ 0 ₫"],
    ];
    for (const [rentFrom, rentTo, label] of forms) {
      const applied = appliedOf({ province: DA_NANG, wards: [HAI_CHAU], rentFrom, rentTo, order: "rent-desc", page: 3 });
      const { container, unmount } = render(<SearchChipList applied={applied} s={s} t={t} />);

      const items = within(screen.getByRole("list", { name: "Bộ lọc đang áp" })).getAllByRole("listitem");
      expect(items.map((item) => item.textContent?.trim()), label).toEqual(["Đà Nẵng", "Phường Hải Châu", label]);
      const chip = screen.getByRole("link", { name: `Bỏ bộ lọc ${label}` });
      expect(chip.getAttribute("href"), label).toBe("/rentals/long-term?province=48&ward=20194&sort=rent-desc");
      expect(chip.className).toContain("min-h-11");
      expect(container.querySelectorAll("a")).toHaveLength(4);
      unmount();
    }
  });

  it("searchChipList_placeChips_keepTheRents", () => {
    const applied = appliedOf({
      province: DA_NANG,
      wards: [HOA_VANG, HAI_CHAU],
      rentFrom: 5_000_000,
      rentTo: 8_000_000,
      order: "rent-asc",
      page: 2,
    });
    const { container } = render(<SearchChipList applied={applied} s={s} t={t} />);

    const rents = "rent-from=5000000&rent-to=8000000";
    expect(links(container)).toEqual([
      ["Đà Nẵng", "Bỏ bộ lọc Đà Nẵng", `/rentals/long-term?${rents}&sort=rent-asc`],
      ["Xã Hòa Vang", "Bỏ bộ lọc Xã Hòa Vang", `/rentals/long-term?province=48&ward=20194&${rents}&sort=rent-asc`],
      ["Phường Hải Châu", "Bỏ bộ lọc Phường Hải Châu", `/rentals/long-term?province=48&ward=20308&${rents}&sort=rent-asc`],
      [
        "Giá từ 5.000.000 ₫ đến 8.000.000 ₫",
        "Bỏ bộ lọc Giá từ 5.000.000 ₫ đến 8.000.000 ₫",
        "/rentals/long-term?province=48&ward=20194&ward=20308&sort=rent-asc",
      ],
      // The only link that drops every filter; the order is no filter.
      ["Xóa mọi bộ lọc", "Xóa mọi bộ lọc", "/rentals/long-term?sort=rent-asc"],
    ]);
  });

  it("searchChipList_rentOnly_chipAndClearAll", () => {
    const { container } = render(<SearchChipList applied={appliedOf({ rentTo: 4_000_000, order: "rent-desc", page: 5 })} s={s} t={t} />);

    expect(within(screen.getByRole("list", { name: "Bộ lọc đang áp" })).getAllByRole("listitem")).toHaveLength(1);
    expect(links(container)).toEqual([
      ["Giá đến 4.000.000 ₫", "Bỏ bộ lọc Giá đến 4.000.000 ₫", "/rentals/long-term?sort=rent-desc"],
      ["Xóa mọi bộ lọc", "Xóa mọi bộ lọc", "/rentals/long-term?sort=rent-desc"],
    ]);
  });
});
