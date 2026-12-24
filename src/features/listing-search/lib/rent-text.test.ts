import { describe, expect, it } from "vitest";

import { cardRent, rentChipText, rentFieldText } from "./rent-text";
import { s } from "./search-place.test-support";

// The rents as the pages write them (listing-search E07-S9 spec 3.7, 3.8, 6.2; BR-3, BR-7): the applied amount in its
// field with dot groups, the rent chip in its three forms, and the card's rent with comma groups.
describe("rent-text", () => {
  it("rentFieldText_dotGroups", () => {
    expect(rentFieldText(5_000_000)).toBe("5.000.000");
    expect(rentFieldText(0)).toBe("0");
    expect(rentFieldText(999)).toBe("999");
    expect(rentFieldText(999_999_999_999_999)).toBe("999.999.999.999.999");
    expect(rentFieldText(null)).toBe("");
  });

  it("rentChipText_threeForms", () => {
    expect(rentChipText(5_000_000, null, s)).toBe("Giá từ 5.000.000 ₫");
    expect(rentChipText(null, 2_000_000, s)).toBe("Giá đến 2.000.000 ₫");
    expect(rentChipText(5_000_000, 8_000_000, s)).toBe("Giá từ 5.000.000 ₫ đến 8.000.000 ₫");
    // A rent of 0 is a value, not "nothing".
    expect(rentChipText(0, null, s)).toBe("Giá từ 0 ₫");
  });

  it("cardRent_allDigitsCommaGroups", () => {
    expect(cardRent(7_500_000)).toBe("7,500,000");
    expect(cardRent(500_000)).toBe("500,000");
    expect(cardRent(12_000_000)).toBe("12,000,000");
  });
});
