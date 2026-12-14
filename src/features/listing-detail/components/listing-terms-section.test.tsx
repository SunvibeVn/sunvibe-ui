import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import { PUBLIC_LISTING } from "../lib/public-listing.test-support";
import type { ListingDetailTranslate, PublicListing } from "../types";

import { ListingDescriptionSection } from "./listing-description-section";
import { ListingSummarySection } from "./listing-summary-section";
import { ListingTermsSection } from "./listing-terms-section";

// The terms of a listing page, and what the three sections hold together (listing-detail E07-S1 spec E07S1-D12, BR-3;
// DP-8 to DP-13, U-3).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

const TWO_FEES: PublicListing = {
  ...PUBLIC_LISTING,
  terms: {
    ...PUBLIC_LISTING.terms,
    mandatoryFees: [
      ...PUBLIC_LISTING.terms.mandatoryFees,
      { name: "Tiền nước", basis: "PROVIDER_TARIFF", amount: null, currency: null, chargeUnit: null },
    ],
  },
};

/** The `dd` texts of a `dl`, by the text of their `dt`, in document order. */
function termRows(container: HTMLElement): Array<[string, string]> {
  return Array.from(container.querySelectorAll("dt")).map((term) => [
    term.textContent ?? "",
    term.nextElementSibling?.textContent ?? "",
  ]);
}

describe("ListingTermsSection", () => {
  it("listingTermsSection_termsAndFeesInOrder", () => {
    const { container, unmount } = render(<ListingTermsSection listing={TWO_FEES} t={t} />);

    expect(screen.getByRole("heading", { level: 2, name: "Điều kiện thuê" })).toBeTruthy();
    const rows = termRows(container);
    expect(rows.map(([label]) => label)).toEqual(["Giá thuê", "Tiền cọc", "Thời hạn thuê tối thiểu", "Kỳ trả", "Phí bắt buộc"]);
    expect(rows[0][1]).toContain("8.000.000 ₫/tháng");
    expect(rows[0][1]).toContain("Có phí bắt buộc khác");
    expect(rows[1][1]).toBe("2 tháng tiền thuê");
    expect(rows[2][1]).toBe("12 tháng");
    expect(rows[3][1]).toBe("Trả hằng tháng");
    const fees = Array.from(container.querySelectorAll("dd li"), (item) => item.textContent);
    expect(fees).toEqual(["Tiền điện: 3.500 ₫/kWh", "Tiền nước: theo giá nhà cung cấp"]);
    unmount();

    const noFee = { ...PUBLIC_LISTING, terms: { ...PUBLIC_LISTING.terms, mandatoryFees: [] } };
    const { container: empty } = render(<ListingTermsSection listing={noFee} t={t} />);
    expect(empty.querySelectorAll("dd li")).toHaveLength(0);
    expect(termRows(empty)[4][1]).toBe("Không có khoản phí bắt buộc nào ngoài giá thuê.");
    expect(termRows(empty)[0][1]).toContain("Không có phí bắt buộc khác");
  });
});

describe("the three sections together", () => {
  function renderAll(listing: PublicListing) {
    return render(
      <div>
        <ListingSummarySection listing={listing} t={t} />
        <ListingTermsSection listing={listing} t={t} />
        <ListingDescriptionSection listing={listing} t={t} />
      </div>,
    );
  }

  it("listingSections_numbers_onlyTheAnswers", () => {
    const { container } = renderAll(PUBLIC_LISTING);

    // The answer's values as the page shows them: rent, deposit months, the fee amount, term, rooms, area, the code's
    // digit groups, the date the shown version went live and the KT-3 date (03/12/2026). "43" is not a value of the
    // answer: it is the digits of the company name 43Space in the KT-3 sentence. No total, no converted deposit, no
    // brokerage fee.
    const answers = new Set(["8.000.000", "2", "3.500", "12", "1", "65", "2222", "01", "2026", "03", "43"]);
    const numbers = (container.textContent ?? "").match(/\d+(?:[.,]\d+)*/g) ?? [];
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.filter((number) => !answers.has(number))).toEqual([]);
  });

  it("listingSections_noButtonNoImage", () => {
    const { container } = renderAll(PUBLIC_LISTING);

    expect(container.querySelector('button, img, picture, svg, [role="img"]')).toBeNull();
  });
});
