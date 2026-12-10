import { describe, expect, it } from "vitest";

import { listingReportBody, readListingReportValues } from "./listing-report-form";

// The values of the report form and the request body built from them (listing-detail E07-S2 spec 3.3, 4.1; E07S2-D8 to
// D10): trimmed texts, blank fields left out, and the consent sent only with a contact.
const TWENTY_UNITS = "Chủ nhà đòi đặt cọc trước";

describe("listingReportBody", () => {
  it("listingReportBody_trimsAndOmits_blankFieldsAbsent", () => {
    const body = listingReportBody("TD-2222-2222", {
      category: "OTHER",
      description: `  ${TWENTY_UNITS}  `,
      contact: "  ",
      consent: false,
    });

    expect(body).toEqual({ listingCode: "TD-2222-2222", category: "OTHER", description: TWENTY_UNITS });
    expect(Object.keys(body)).toEqual(["listingCode", "category", "description"]);

    const bare = listingReportBody("TD-2222-2222", { category: "ALREADY_RENTED", description: " \n ", contact: "", consent: true });
    expect(bare).toEqual({ listingCode: "TD-2222-2222", category: "ALREADY_RENTED" });
    expect(Object.keys(bare)).toEqual(["listingCode", "category"]);
  });

  it("listingReportBody_contact_consentConstant", () => {
    expect(
      listingReportBody("TD-2222-2222", { category: "SUSPECTED_SCAM", description: "", contact: " 0905 123 456 ", consent: true }),
    ).toEqual({
      listingCode: "TD-2222-2222",
      category: "SUSPECTED_SCAM",
      contact: "0905 123 456",
      consent: { accepted: true, noticeVersion: "listing-report-2026-11-14" },
    });
  });
});

describe("readListingReportValues", () => {
  it("readListingReportValues_formData_textsAndConsent", () => {
    const form = new FormData();
    form.set("category", "MONEY_REQUESTED");
    form.set("description", " mô tả ");
    form.set("contact", "a@b.vn");
    form.set("consent", "on");

    expect(readListingReportValues(form)).toEqual({
      category: "MONEY_REQUESTED",
      description: " mô tả ",
      contact: "a@b.vn",
      consent: true,
    });
    expect(readListingReportValues(new FormData())).toEqual({ category: "", description: "", contact: "", consent: false });
  });
});
