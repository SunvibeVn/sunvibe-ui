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
export const SCRIPT_VERSION = "landlord-check-2027-01";

/** The server keeps no time of a call before this year. */
const EARLIEST_CONTACT = Date.parse("2000-01-01T00:00:00Z");

export const CHECK_NUMBERS: readonly CheckNumber[] = ["LEAD_PHONE", "LANDLORD_PHONE", "ORIGINAL_DOCUMENT_PHONE"];

/** An acceptance rests on who sent the lead, so "I did not ask" is no answer there. */
export const LEAD_SENDERS: readonly LeadSender[] = ["LANDLORD", "OTHER_NOT_STAFF", "STAFF"];

export type AcceptanceValues = {
  method: CheckMethod | "";
  /** A `datetime-local` value, Vietnam time. */
  contactedAt: string;
  leadSentBy: LeadSender | "";
  numbers: readonly CheckNumber[];
  nameMatchesPaper: boolean;
  /** The stopped property the paper is for, by its code; "" for none of them, absent while nobody has said. */
  stoppedCode?: string;
  /** Whether the landlord still wants the stopped property advertised; absent while nobody has said. */
  stillWanted?: boolean;
  basis: string;
};
/** What a form states about one call or meeting; the name of the paper only where it is asked about. */
export type CallValues<S extends RefusalLeadSender = RefusalLeadSender> = Pick<AcceptanceValues, "method" | "contactedAt" | "numbers"> & {
  leadSentBy: S | "";
  nameMatchesPaper?: boolean;
};
export type AcceptancePart =
  | "method"
  | "contactedAt"
  | "leadSentBy"
  | "independentNumber"
  | "landlordNumber"
  | "nameMatchesPaper"
  | "stoppedHome"
  | "stillWanted"
  | "basis";
export type AcceptanceProblems = { contactedAt?: "invalid" | "future" | "notAfter"; basis?: TextProblem };

export const EMPTY_ACCEPTANCE: AcceptanceValues = {
  method: "",
  contactedAt: "",
  leadSentBy: "",
  numbers: [],
  nameMatchesPaper: false,
  basis: "",
};

/** The lead's phone is an independent number only when the landlord sent the lead and nothing speaks against it. */
export const leadPhoneCounts = (leadSentBy: CallValues["leadSentBy"], context: PaperCheckContext): boolean =>
  leadSentBy === "LANDLORD" && context.leadPhoneUsable === true;

/** The landlord was reached on the lead's phone, and it counts. */
export function leadPhoneServes(values: Pick<CallValues, "numbers" | "leadSentBy">, context: PaperCheckContext): boolean {
  return values.numbers.includes("LEAD_PHONE") && leadPhoneCounts(values.leadSentBy, context);
}

/** The stopped properties of the record that the paper may be for; none on a lead with a result, whose own home counts (4.4). */
export function stoppedCodes(context: PaperCheckContext): readonly string[] {
  const { ownHome, stoppedPropertyCodes } = context.returnAfterWithdrawal ?? {};
  return ownHome === true ? [] : (stoppedPropertyCodes ?? []);
}

/** The chosen property, as long as it is still among the stopped ones. */
const chosenCode = (values: AcceptanceValues, context: PaperCheckContext): string | undefined =>
  stoppedCodes(context).find((code) => code === values.stoppedCode);

/** The paper is for a stopped property, so the server wants to know whether the landlord still wants it advertised. */
export function needsStillWanted(values: AcceptanceValues, context: PaperCheckContext): boolean {
  return context.returnAfterWithdrawal?.ownHome === true || chosenCode(values, context) !== undefined;
}

const needsWhichHome = (values: AcceptanceValues, context: PaperCheckContext): boolean =>
  stoppedCodes(context).length > 0 && values.stoppedCode !== "" && chosenCode(values, context) === undefined;

/**
 * Whether the landlord is asked about advertising: about a stopped property, and on a lead without a result also after a
 * withdrawal recorded there or an account's own, where no field carries the answer (4.4, PL-31). Those two stay in the
 * context for good, so with a result they ask nothing by themselves.
 */
export function asksAboutAdvertising(values: AcceptanceValues, context: PaperCheckContext, hasResult: boolean): boolean {
  if (needsStillWanted(values, context) || needsWhichHome(values, context)) return true;
  return !hasResult && (Boolean(context.accountWithdrawnAt) || (context.withdrawals?.newest ?? []).length > 0);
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
    stoppedHome: needsWhichHome(values, context),
    stillWanted: needsStillWanted(values, context) && values.stillWanted === undefined,
    basis: cleanText(values.basis) === "",
  };
  return (Object.keys(missing) as AcceptancePart[]).filter((part) => missing[part]);
}

/** The instant of a `datetime-local` value; null when it is none. */
export function instantOf(value: string): string | null {
  try {
    return localInputToInstant(value);
  } catch {
    return null;
  }
}

/**
 * What is wrong with the values that were given; `now` in milliseconds. A call counts only after `earliest`: the field has
 * minutes and that time has seconds, so a call in the same minute counts as before it (4.7, P8-D18).
 */
export function acceptanceProblems(values: AcceptanceValues, now: number, earliest?: string | null): AcceptanceProblems {
  const problems: AcceptanceProblems = {};
  const instant = instantOf(values.contactedAt);
  if (instant === null || Date.parse(instant) < EARLIEST_CONTACT) problems.contactedAt = "invalid";
  else if (Date.parse(instant) > now) problems.contactedAt = "future";
  else if (earliest && Date.parse(instant) <= Date.parse(earliest)) problems.contactedAt = "notAfter";
  const basis = textProblem(values.basis, REASON_MAX);
  if (basis !== null) problems.basis = basis;
  return problems;
}

/** The body of checked values. A number that does not count is not claimed, a meeting names none, and nothing unasked is sent. */
export function acceptanceBody(values: AcceptanceValues, context: PaperCheckContext): PaperCheckInput {
  const code = chosenCode(values, context);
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
    ...(code === undefined ? {} : { stoppedPropertyCode: code }),
    ...(needsStillWanted(values, context) ? { stillWantsAdvertising: values.stillWanted } : {}),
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
    // Of evidence that a case answer bound (PL-40), or that a manager corrected, the typed number counts for nothing.
    return reason !== "PHONE_OUTDATED" || (context.phoneDiffers === true && context.boundByAnswer !== true && context.correction !== true);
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
