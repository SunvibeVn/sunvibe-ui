import type { z } from "zod";

import type vi from "@/i18n/messages/vi.json";

import type { ListingReportValues } from "./listing-report-form";

type ReportMessages = typeof vi.ListingDetail.report;

/** Dotted path of every leaf string below a message object. */
type LeafPaths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${LeafPaths<T[K]>}`;
}[keyof T & string];

/** A key of `ListingDetail.report`; a path that is not in vi.json fails `npm run typecheck`. */
export type ReportKey = LeafPaths<ReportMessages>;

/** The fields of the report form that show a problem under them. */
export type ReportField = "category" | "description" | "contact" | "consent";

/** A field to the key of its problem. */
export type FieldErrors = Partial<Record<ReportField, ReportKey>>;

/**
 * What the report form's action returns to it through `useActionState` (forms.mdc): the problems of its fields, or a
 * sentence for the whole form (a key, never the server's text), with what was typed; or, after a 202, what the notice
 * reads (listing-detail E07-S2 spec 3.3, 6.1).
 */
export type ListingReportFormState = {
  status: "idle" | "error" | "success";
  messageKey?: ReportKey;
  fieldErrors?: FieldErrors;
  values?: ListingReportValues;
  success?: { category: string; companyChannelOrNull: string | null };
};

export const initialListingReportState: ListingReportFormState = { status: "idle" };

/** The schema's problems, as the keys of `ListingDetail.report.errors` (listing-report.schema.ts). */
const PROBLEM_KEYS: Record<string, ReportKey> = {
  category: "errors.category",
  descriptionShort: "errors.descriptionShort",
  descriptionLong: "errors.descriptionLong",
  contact: "errors.contact",
  consent: "errors.consent",
};

const REPORT_FIELDS: readonly string[] = ["category", "description", "contact", "consent"] satisfies ReportField[];

const isReportField = (field: string): field is ReportField => REPORT_FIELDS.includes(field);

/** The key of the first problem of each field, by the first segment of its path. */
export function fieldErrorsOf(error: z.ZodError): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    const key = PROBLEM_KEYS[issue.message];
    if (isReportField(field) && key !== undefined && !(field in fieldErrors)) fieldErrors[field] = key;
  }
  return fieldErrors;
}

export function invalidState(fieldErrors: FieldErrors, values: ListingReportValues): ListingReportFormState {
  return { status: "error", fieldErrors, values };
}

export function messageState(messageKey: ReportKey, values: ListingReportValues): ListingReportFormState {
  return { status: "error", messageKey, values };
}

export function successState(category: string, companyChannelOrNull: string | null): ListingReportFormState {
  return { status: "success", success: { category, companyChannelOrNull } };
}
