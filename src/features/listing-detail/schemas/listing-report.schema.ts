import { z } from "zod";

import type { components } from "@/api/generated/schema";

// The checks of the report form before anything is sent (listing-detail E07-S2 spec 3.2), as the server checks
// ListingReportRequest (E07S2-D8 to D10). Each issue's message is a key under `ListingDetail.report.errors`, at its field's
// path. The server stays the authority: it alone refuses a U+0000 in the description (spec 3.3).

export type ReportCategory = components["schemas"]["ListingReportRequest"]["category"];

/** BR-11's six categories, in its order (E07S2-D18). */
export const REPORT_CATEGORIES = [
  "WRONG_INFORMATION",
  "ALREADY_RENTED",
  "SUSPECTED_SCAM",
  "MONEY_REQUESTED",
  "PRIVACY_EXPOSURE",
  "OTHER",
] as const satisfies readonly ReportCategory[];

/** Lengths in UTF-16 units, as the server counts them (`String.length`). */
export const DESCRIPTION_MAX = 1000;
export const OTHER_DESCRIPTION_MIN = 20;
export const CONTACT_MAX = 254;

// The phone rule of acquisition BR-2, copied from owner intake (owner-intake.schema.ts), not imported: space, tab, CR, LF,
// VT, FF (not NBSP, so no \s), dot, dash and parentheses are separators (E07S2-D3).
const PHONE_SEPARATORS = /[ \t\r\n\v\f.()-]/g;
const PHONE_PATTERN = /^(0|\+84)[1-9][0-9]{8}$/;
// E07S2-D8: a pattern Java and JS read the same: no space, control or DEL character, one @, a dotted domain.
const EMAIL_PATTERN = /^[^@\x00-\x20\x7F]{1,64}@[^@.\x00-\x20\x7F]+(\.[^@.\x00-\x20\x7F]+)+$/;

export function isReportCategory(value: string): value is ReportCategory {
  return (REPORT_CATEGORIES as readonly string[]).includes(value);
}

/** A Vietnamese phone number once its separators are removed (acquisition BR-2). */
export function isReportPhone(value: string): boolean {
  return PHONE_PATTERN.test(value.replace(PHONE_SEPARATORS, ""));
}

/** An e-mail of E07S2-D8, at most 254 units. */
export function isReportEmail(value: string): boolean {
  return value.length <= CONTACT_MAX && EMAIL_PATTERN.test(value);
}

/** A trimmed contact with `@` is an e-mail; any other is a phone (E07S2-D8). */
function isReportContact(contact: string): boolean {
  return contact.includes("@") ? isReportEmail(contact) : isReportPhone(contact);
}

export const listingReportSchema = z
  .object({ category: z.string(), description: z.string(), contact: z.string(), consent: z.boolean() })
  .superRefine((values, context) => {
    const problem = (field: string, message: string) => context.addIssue({ code: "custom", path: [field], message });
    if (!isReportCategory(values.category)) problem("category", "category");

    const description = values.description.trim();
    if (description.length > DESCRIPTION_MAX) problem("description", "descriptionLong");
    else if (values.category === "OTHER" && description.length < OTHER_DESCRIPTION_MIN) problem("description", "descriptionShort");

    const contact = values.contact.trim();
    if (contact === "") return;
    if (!isReportContact(contact)) problem("contact", "contact");
    if (!values.consent) problem("consent", "consent");
  });
