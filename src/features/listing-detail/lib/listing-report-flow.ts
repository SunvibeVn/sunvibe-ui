import type { PublicApiHttpError, PublicApiResult } from "@/lib/api";

import { listingReportSchema } from "../schemas/listing-report.schema";
import { sendListingReport, type ListingReportAccepted } from "../services/listing-report-api";

import {
  fieldErrorsOf,
  invalidState,
  messageState,
  successState,
  type FieldErrors,
  type ListingReportFormState,
  type ReportField,
  type ReportKey,
} from "./form-state";
import { listingReportBody, type ListingReportBody, type ListingReportValues } from "./listing-report-form";

export type ListingReportDependencies = {
  send?: (body: ListingReportBody) => Promise<PublicApiResult<ListingReportAccepted>>;
  /** A client error log; it never receives what was typed (E07S2-P11, RP-12). */
  log?: (message: string, details: unknown) => void;
};

/** The server's entries of a 400 VALIDATION_FAILED that the reporter can mend, under their fields (spec 3.3). */
const SERVER_FIELDS: Record<string, { field: ReportField; key: ReportKey }> = {
  // The browser does not check U+0000: only the server refuses it (spec 3.3).
  description: { field: "description", key: "errors.descriptionInvalid" },
  contact: { field: "contact", key: "errors.contact" },
  consent: { field: "consent", key: "errors.consent" },
  "consent.accepted": { field: "consent", key: "errors.consent" },
  "consent.noticeVersion": { field: "consent", key: "errors.consent" },
};

const FE_BUG = "listing-report: request refused because of an FE bug";

/** The channel of a 202, or null; a blank one reads as none. */
function channelOf(data: ListingReportAccepted | undefined): string | null {
  const channel = data?.companyChannel;
  return typeof channel === "string" && channel !== "" ? channel : null;
}

/** A 400 VALIDATION_FAILED: the entries the reporter can mend show under their fields; any other, or none, is a page bug. */
function validationState(
  result: PublicApiHttpError,
  values: ListingReportValues,
  log: NonNullable<ListingReportDependencies["log"]>,
): ListingReportFormState {
  const fieldErrors: FieldErrors = {};
  let pageBug = result.fieldErrors.length === 0;
  for (const entry of result.fieldErrors) {
    const mapped = SERVER_FIELDS[entry.field];
    if (mapped === undefined) pageBug = true;
    else fieldErrors[mapped.field] ??= mapped.key;
  }
  if (!pageBug) return invalidState(fieldErrors, values);
  // The page sent a code or a category the server refused, or the server named no field: a bug of the page. The log
  // holds the status and the code only (E07S2-P11).
  log(FE_BUG, { status: result.status, code: result.code });
  const generic = messageState("errors.generic", values);
  return Object.keys(fieldErrors).length === 0 ? generic : { ...generic, fieldErrors };
}

/**
 * One press of "Gửi báo cáo" (listing-detail E07-S2 spec 3.2, 3.3): the schema first (nothing is sent when it fails),
 * then one request with the body of spec 4.1, then the state the form shows. The code of an answer is mapped, never its
 * message; every 202 reads alike, whatever the server did with the report (AC-4).
 */
export async function submitListingReport(
  code: string,
  values: ListingReportValues,
  { send = sendListingReport, log = console.error }: ListingReportDependencies = {},
): Promise<ListingReportFormState> {
  const checked = listingReportSchema.safeParse(values);
  if (!checked.success) return invalidState(fieldErrorsOf(checked.error), values);

  let result: PublicApiResult<ListingReportAccepted>;
  try {
    result = await send(listingReportBody(code, values));
  } catch (cause) {
    // toPublicResult never throws; this is a broken setup such as a missing NEXT_PUBLIC_API_URL. Only the message or the
    // type: a raw thrown value could carry what was typed.
    log("listing-report: could not send the request", cause instanceof Error ? cause.message : typeof cause);
    return messageState("errors.generic", values);
  }

  if (result.ok) return successState(values.category, channelOf(result.data));
  if (result.kind === "network") return messageState("errors.generic", values);
  if (result.code === "RATE_LIMITED" || result.status === 429) return messageState("errors.rateLimited", values);
  if (result.status === 400 && result.code === "VALIDATION_FAILED") return validationState(result, values, log);
  return messageState("errors.generic", values);
}
