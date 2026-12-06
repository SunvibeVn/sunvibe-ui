import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { previewListing, previewMatches } from "../data/content";
import { ProductPreview } from "./product-preview";

// Pin (design-system-foundation spec 6.4, U-29): every text of the illustrative card stays (DSF-D12).
describe("ProductPreview (pin)", () => {
  it("productPreview_texts", () => {
    render(<ProductPreview />);

    for (const text of [
      "Sunvibe AI is matching",
      "Live",
      "Listing",
      previewListing.title,
      previewListing.details,
      "Viewing scheduled with Linh for Sat, 10:00 AM. Lease draft and background check started automatically.",
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    for (const tenant of previewMatches) {
      expect(screen.getByText(tenant.name[0])).toBeTruthy();
      expect(screen.getByText(tenant.name)).toBeTruthy();
      expect(screen.getByText(tenant.note)).toBeTruthy();
      expect(screen.getByText(`${tenant.score}% match`)).toBeTruthy();
    }
  });
});
