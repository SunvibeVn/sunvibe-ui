import type { components } from "@/api/generated/schema";

import type { ReportCategory } from "../schemas/listing-report.schema";

// The report form without JSX (listing-detail E07-S2 spec 3.3, 4.1; E07S2-D8 to D10): its values as typed, and the
// request body built from them.

/** What the reporter typed, untrimmed; `category` is "" until a radio is picked. */
export type ListingReportValues = { category: string; description: string; contact: string; consent: boolean };

export type ListingReportBody = components["schemas"]["ListingReportRequest"];

export const EMPTY_LISTING_REPORT: ListingReportValues = { category: "", description: "", contact: "", consent: false };

/** The version of BR-11's consent sentence this page shows; it moves with the sentence (E07S2-D9). */
export const REPORT_NOTICE_VERSION = "listing-report-2026-11-14";

/** The form's fields by name; the consent box is in the form only while the contact holds text. */
export function readListingReportValues(formData: FormData): ListingReportValues {
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    category: text("category"),
    description: text("description"),
    contact: text("contact"),
    consent: formData.get("consent") !== null,
  };
}

/**
 * The body of spec 4.1 for values the schema accepted: the texts trimmed, a blank one left out, and the consent constant
 * sent with a contact only. Optional fields are omitted, never null.
 */
export function listingReportBody(code: string, values: ListingReportValues): ListingReportBody {
  const description = values.description.trim();
  const contact = values.contact.trim();
  return {
    listingCode: code,
    // The schema accepted only one of the six categories.
    category: values.category as ReportCategory,
    ...(description === "" ? {} : { description }),
    ...(contact === "" ? {} : { contact, consent: { accepted: true, noticeVersion: REPORT_NOTICE_VERSION } }),
  };
}
