import { localInputToInstant } from "@/lib/format/vietnam-time";

import type {
  CheckMethod,
  CheckNumber,
  LeadSender,
  PaperCancellationInput,
  PaperCheckContext,
  PaperCheckInput,
  PaperRefusalInput,
  PaperRefusalReason,
  RefusalLeadSender,
} from "../types";

import { cleanText, REASON_MAX, type TextProblem, textProblem } from "./intake-text";

// What a checker states about evidence on paper (property-create paper owner 4.4, BR-26, BR-28), as the server's
// PaperCheckPolicy decides it; the server stays the authority. Nothing here is kept outside the form.

/** The questions this page shows. It goes with an acceptance, so it must name what was on the screen (P7-D8). */
export const SCRIPT_VERSION = "landlord-check-2026-12";

/** The server keeps no time of a call before this year. */
const EARLIEST_CONTACT = Date.parse("2000-01-01T00:00:00Z");

export const CHECK_NUMBERS: readonly CheckNumber[] = ["LEAD_PHONE", "LANDLORD_PHONE", "ORIGINAL_DOCUMENT_PHONE"];

export type AcceptanceValues = {
  method: CheckMethod | "";
  /** A `datetime-local` value, Vietnam time. */
  contactedAt: string;
  leadSentBy: LeadSender | "";
  numbers: readonly CheckNumber[];
  nameMatchesPaper: boolean;
  basis: string;
};
export type AcceptancePart = "method" | "contactedAt" | "leadSentBy" | "independentNumber" | "landlordNumber" | "nameMatchesPaper" | "basis";
export type AcceptanceProblems = { contactedAt?: "invalid" | "future"; basis?: TextProblem };

export const EMPTY_ACCEPTANCE: AcceptanceValues = {
  method: "",
  contactedAt: "",
  leadSentBy: "",
  numbers: [],
  nameMatchesPaper: false,
  basis: "",
};

/** The lead's phone is an independent number only when the landlord sent the lead and nothing speaks against it. */
export const leadPhoneCounts = (leadSentBy: AcceptanceValues["leadSentBy"], context: PaperCheckContext): boolean =>
  leadSentBy === "LANDLORD" && context.leadPhoneUsable === true;

/** The landlord was reached on the lead's phone, and it counts. */
export function leadPhoneServes(values: AcceptanceValues, context: PaperCheckContext): boolean {
  return values.numbers.includes("LEAD_PHONE") && leadPhoneCounts(values.leadSentBy, context);
}

/** What is still needed before an acceptance can be sent; a meeting needs no number. */
export function missingParts(values: AcceptanceValues, context: PaperCheckContext): AcceptancePart[] {
  const serves = leadPhoneServes(values, context);
  const call = values.method === "CALL";
  const missing: Record<AcceptancePart, boolean> = {
    method: values.method === "",
    contactedAt: values.contactedAt === "",
    leadSentBy: values.leadSentBy === "",
    independentNumber: call && !serves && !values.numbers.includes("ORIGINAL_DOCUMENT_PHONE"),
    landlordNumber: call && !values.numbers.includes("LANDLORD_PHONE") && !(serves && context.sameAsLeadPhone === true),
    nameMatchesPaper: !values.nameMatchesPaper,
    basis: cleanText(values.basis) === "",
  };
  return (Object.keys(missing) as AcceptancePart[]).filter((part) => missing[part]);
}

function instantOf(value: string): string | null {
  try {
    return localInputToInstant(value);
  } catch {
    return null;
  }
}

/** What is wrong with the values that were given; `now` in milliseconds. */
export function acceptanceProblems(values: AcceptanceValues, now: number): AcceptanceProblems {
  const problems: AcceptanceProblems = {};
  const instant = instantOf(values.contactedAt);
  if (instant === null || Date.parse(instant) < EARLIEST_CONTACT) problems.contactedAt = "invalid";
  else if (Date.parse(instant) > now) problems.contactedAt = "future";
  const basis = textProblem(values.basis, REASON_MAX);
  if (basis !== null) problems.basis = basis;
  return problems;
}

/** The body of checked values. A number that does not count is not claimed, and a meeting names none. */
export function acceptanceBody(values: AcceptanceValues, context: PaperCheckContext): PaperCheckInput {
  const used = CHECK_NUMBERS.filter((name) => (name === "LEAD_PHONE" ? leadPhoneServes(values, context) : values.numbers.includes(name)));
  return {
    proofId: context.proofId ?? "",
    expectedVersion: context.version ?? 0,
    landlordVersion: context.landlordVersion ?? 0,
    questionVersion: SCRIPT_VERSION,
    method: values.method as CheckMethod,
    contactedAt: localInputToInstant(values.contactedAt),
    leadSentBy: values.leadSentBy as LeadSender,
    ...(values.method === "CALL" ? { numbersUsed: used } : {}),
    nameMatchesPaper: values.nameMatchesPaper,
    basis: cleanText(values.basis),
  };
}

export type RefusalValues = { reason: PaperRefusalReason | ""; leadSentBy: RefusalLeadSender | ""; basis: string };
export type RefusalProblems = { reason?: "required"; leadSentBy?: "required"; basis?: TextProblem };

export const EMPTY_REFUSAL: RefusalValues = { reason: "", leadSentBy: "", basis: "" };

/** Whether a refusal for this reason uses up the one that a checker has on a lead (BR-28), in the order of the contract. */
const COUNTS: Record<PaperRefusalReason, boolean> = {
  DOCUMENT_MISMATCH: true,
  LANDLORD_DENIED: true,
  OTHER_PERSON: true,
  OTHER: true,
  DOCUMENT_MISSING: false,
  OUT_OF_SCOPE: false,
  PHONE_OUTDATED: false,
};

/** The reasons this checker can still give for this evidence. */
export function refusalReasons(context: PaperCheckContext): PaperRefusalReason[] {
  return (Object.keys(COUNTS) as PaperRefusalReason[]).filter((reason) => {
    if (COUNTS[reason] && context.countingRefusalUsed === true) return false;
    // Of evidence that a case answer bound, the typed number counts for nothing (PL-40).
    return reason !== "PHONE_OUTDATED" || (context.phoneDiffers === true && context.boundByAnswer !== true);
  });
}

/** The chosen reason, or none when the evidence was read again and no longer offers it. */
export const offeredReason = (reason: RefusalValues["reason"], context: PaperCheckContext): RefusalValues["reason"] =>
  reason !== "" && refusalReasons(context).includes(reason) ? reason : "";

export function refusalProblems(values: RefusalValues, context: PaperCheckContext): RefusalProblems {
  const problems: RefusalProblems = {};
  if (offeredReason(values.reason, context) === "") problems.reason = "required";
  if (values.leadSentBy === "") problems.leadSentBy = "required";
  const basis = textProblem(values.basis, REASON_MAX);
  if (basis !== null) problems.basis = basis;
  return problems;
}

export function refusalBody(values: RefusalValues, context: PaperCheckContext): PaperRefusalInput {
  return {
    proofId: context.proofId ?? "",
    expectedVersion: context.version ?? 0,
    reason: values.reason as PaperRefusalReason,
    leadSentBy: values.leadSentBy as RefusalLeadSender,
    basis: cleanText(values.basis),
  };
}

export function cancellationBody(basis: string, context: PaperCheckContext): PaperCancellationInput {
  return {
    proofId: context.proofId ?? "",
    expectedVersion: context.version ?? 0,
    landlordVersion: context.landlordVersion ?? 0,
    basis: cleanText(basis),
  };
}
