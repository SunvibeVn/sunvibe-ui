import { describe, expect, it } from "vitest";

import type { ListingReportValues } from "../lib/listing-report-form";

import { listingReportSchema } from "./listing-report.schema";

// The checks of the report form before anything is sent (listing-detail E07-S2 spec 3.2; E07S2-D8 to D10). Each issue's
// message is a key under ListingDetail.report.errors, at its field's path. The inputs are the server's (plan Task A1).
const VALID: ListingReportValues = { category: "WRONG_INFORMATION", description: "", contact: "", consent: false };

/** The first problem of each field, as the form shows them. */
function problems(values: ListingReportValues): Record<string, string> {
  const result = listingReportSchema.safeParse(values);
  if (result.success) return {};
  const found: Record<string, string> = {};
  for (const issue of result.error.issues) found[String(issue.path[0])] ??= issue.message;
  return found;
}

const NUL = String.fromCharCode(0);

describe("listingReportSchema", () => {
  it("listingReportSchema_noCategory_categoryError", () => {
    expect(problems({ ...VALID, category: "" })).toEqual({ category: "category" });
    expect(problems({ ...VALID, category: "SALE" })).toEqual({ category: "category" });
    expect(problems(VALID)).toEqual({});
  });

  it("listingReportSchema_otherShortDescription_descriptionError", () => {
    const nineteenUnits = "😀" + "a".repeat(17);
    expect(nineteenUnits.length).toBe(19);

    expect(problems({ ...VALID, category: "OTHER", description: nineteenUnits })).toEqual({ description: "descriptionShort" });
    expect(problems({ ...VALID, category: "OTHER", description: "   " })).toEqual({ description: "descriptionShort" });
    expect(problems({ ...VALID, category: "OTHER", description: ` ${"a".repeat(19)} ` })).toEqual({
      description: "descriptionShort",
    });
    // Another category needs no description.
    expect(problems({ ...VALID, category: "SUSPECTED_SCAM", description: "abc" })).toEqual({});
  });

  it("listingReportSchema_otherTwentyUnits_valid", () => {
    const twentyUnits = "😀" + "a".repeat(18);
    expect(twentyUnits.length).toBe(20);

    expect(problems({ ...VALID, category: "OTHER", description: twentyUnits })).toEqual({});
  });

  it("listingReportSchema_descriptionOverThousand_descriptionError", () => {
    expect(problems({ ...VALID, description: `  ${"a".repeat(1001)}  ` })).toEqual({ description: "descriptionLong" });
    expect(problems({ ...VALID, category: "OTHER", description: "a".repeat(1001) })).toEqual({ description: "descriptionLong" });
    expect(problems({ ...VALID, description: `  ${"a".repeat(1000)}  ` })).toEqual({});
  });

  it.each([
    "0905 123 456",
    "0905.123.456",
    "(0905)-123-456",
    "0905\t123\n456",
    "+84905123456",
    "+84 905 123 456",
    "a@b.vn",
    "ten.ho+x@mail.example.com",
    `  a@b.vn  `,
    "x".repeat(60) + "@" + "y".repeat(190) + ".vn",
  ])("listingReportSchema_contactForms_phoneOrEmailValid (%s)", (contact) => {
    expect(problems({ ...VALID, contact, consent: true })).toEqual({});
  });

  it.each([
    "090512345",
    "0005123456",
    "84905123456",
    "abc",
    "a@b",
    "a@@b.vn",
    "@b.vn",
    "a b@c.vn",
    "a@b..vn",
    `a${NUL}@b.vn`,
    "x".repeat(65) + "@b.vn",
    "x".repeat(60) + "@" + "y".repeat(191) + ".vn",
  ])("listingReportSchema_badContact_contactError (%s)", (contact) => {
    expect(problems({ ...VALID, contact, consent: true })).toEqual({ contact: "contact" });
  });

  it("listingReportSchema_badContact_lengthsAsNamed", () => {
    // The two long e-mails of the list above: 254 units are taken, 255 refused (E07S2-D8).
    expect(("x".repeat(60) + "@" + "y".repeat(190) + ".vn").length).toBe(254);
    expect(("x".repeat(60) + "@" + "y".repeat(191) + ".vn").length).toBe(255);
  });

  it("listingReportSchema_contactWithoutConsent_consentError", () => {
    expect(problems({ ...VALID, contact: "0905 123 456", consent: false })).toEqual({ consent: "consent" });
    expect(problems({ ...VALID, contact: "abc", consent: false })).toEqual({ contact: "contact", consent: "consent" });
  });

  it("listingReportSchema_blankContact_noConsentNeeded", () => {
    expect(problems({ ...VALID, contact: "", consent: false })).toEqual({});
    expect(problems({ ...VALID, contact: " \t ", consent: false })).toEqual({});
  });
});
