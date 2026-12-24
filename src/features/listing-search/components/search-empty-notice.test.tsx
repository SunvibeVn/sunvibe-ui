import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DA_NANG, SON_TRA, appliedOf, s, t } from "../lib/search-place.test-support";

import { SearchEmptyNotice } from "./search-empty-notice";

// The page with no card (listing-search E07-S8 spec 3.4; BR-9, US-8 AC-1, AC-2, E-3; S8-AC-12): with filters, the
// sentence with the chips and "Xóa mọi bộ lọc"; without, the other sentence alone. No suggestion, no loosened filter.
const EMPTY = "Không có tin nào khớp bộ lọc của bạn.";
const EMPTY_ALL = "Hiện chưa có tin cho thuê nào trên 43space.";

describe("SearchEmptyNotice", () => {
  it("searchEmptyNotice_filtered_sentenceChipsClearAll", () => {
    const applied = appliedOf({ province: DA_NANG, wards: [SON_TRA], order: "rent-desc" });
    const { container } = render(<SearchEmptyNotice filtered applied={applied} s={s} t={t} />);

    const sentence = screen.getByText(EMPTY);
    expect(sentence.tagName).toBe("P");
    expect(sentence.textContent?.trim()).toBe(EMPTY);
    expect(screen.queryByText(EMPTY_ALL)).toBeNull();
    const chips = screen.getByRole("list", { name: "Bộ lọc đang áp" });
    expect(Boolean(sentence.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // The chips and "Xóa mọi bộ lọc", nothing more: no suggestion or other search.
    expect(Array.from(container.querySelectorAll("a"), (link) => link.getAttribute("href"))).toEqual([
      "/rentals/long-term?sort=rent-desc",
      "/rentals/long-term?province=48&sort=rent-desc",
      "/rentals/long-term?sort=rent-desc",
    ]);
    expect(screen.getByRole("link", { name: "Xóa mọi bộ lọc" }).getAttribute("href")).toBe("/rentals/long-term?sort=rent-desc");
  });

  // listing-search E07-S9 spec 3.7 point 6 (BR-9, E-3): a rent alone is a filter, so the page with no card says the
  // sentence for filters with the rent's chip, never the sentence for a site without listings.
  it("searchEmptyNotice_rentOnly_filteredSentence", () => {
    const { container } = render(
      <SearchEmptyNotice filtered applied={appliedOf({ rentFrom: 20_000_000, order: "rent-asc" })} s={s} t={t} />,
    );

    const sentence = screen.getByText(EMPTY);
    expect(sentence.textContent?.trim()).toBe(EMPTY);
    expect(screen.queryByText(EMPTY_ALL)).toBeNull();
    expect(Array.from(container.querySelectorAll("a"), (link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["Giá từ 20.000.000 ₫", "/rentals/long-term?sort=rent-asc"],
      ["Xóa mọi bộ lọc", "/rentals/long-term?sort=rent-asc"],
    ]);
  });

  it("searchEmptyNotice_all_sentenceOnly", () => {
    const { container } = render(<SearchEmptyNotice filtered={false} applied={appliedOf({ order: "rent-asc" })} s={s} t={t} />);

    const sentence = screen.getByText(EMPTY_ALL);
    expect(sentence.tagName).toBe("P");
    expect(sentence.textContent?.trim()).toBe(EMPTY_ALL);
    expect(container.textContent).toBe(EMPTY_ALL);
    expect(container.querySelector("a, ul, button")).toBeNull();
  });
});
