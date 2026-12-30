import { localInputToInstant } from "@/lib/format/vietnam-time";

import type { CheckMethod, OldConfirmationsInput, PaperCheckContext, RefusalLeadSender } from "../types";

import { cleanText, REASON_MAX, type TextProblem, textProblem } from "./intake-text";
import { type CallValues, CHECK_NUMBERS, instantOf, LEAD_SENDERS, leadPhoneServes } from "./paper-check-form";

// What the landlord on paper says about the accounts that once confirmed the lead (property-create paper owner 4.7, "Old
// confirmations", PL-49). One answer is for all of them, and nothing here names one. The server stays the authority.

/** The questions this page shows, apart from those of an acceptance; an answer sends it back. */
export const OLD_CONFIRMATIONS_VERSION = "old-confirmations-2027-01";

const DAY_MS = 24 * 60 * 60 * 1000;

export type OldConfirmationsAnswer = OldConfirmationsInput["answer"];
export type OldConfirmationsValues = CallValues & {
  answer: OldConfirmationsAnswer | "";
  /** Whose account it was, by the landlord's word. */
  confirmedBy: OldConfirmationsInput["confirmedBy"] | "";
  basis: string;
};
export type OldConfirmationsPart =
  | "answer"
  | "confirmedBy"
  | "method"
  | "contactedAt"
  | "leadSentBy"
  /** A yes: a number that no staff member filled in. */
  | "independentNumber"
  /** A no: any number. */
  | "number"
  | "basis";
export type OldConfirmationsProblems = {
  method?: "meeting";
  contactedAt?: "invalid" | "future" | "notAfter" | "tooOld";
  basis?: TextProblem;
};

export const EMPTY_OLD_CONFIRMATIONS: OldConfirmationsValues = {
  answer: "",
  confirmedBy: "",
  method: "",
  contactedAt: "",
  leadSentBy: "",
  numbers: [],
  basis: "",
};

const SENDERS: Record<OldConfirmationsAnswer, readonly RefusalLeadSender[]> = {
  AGREED: LEAD_SENDERS,
  NOT_AGREED: [...LEAD_SENDERS, "NOT_ASKED"],
  // Nobody has to have spoken with the landlord, so nothing is heard from them.
  IN_DOUBT: ["STAFF", "NOT_ASKED"],
};

export const offeredSenders = (answer: OldConfirmationsAnswer): readonly RefusalLeadSender[] => SENDERS[answer];

/** The answers that the server would store with the evidence shown; none beside other questions than those of this page. */
export function offeredAnswers({ accountConfirmations }: PaperCheckContext): OldConfirmationsAnswer[] {
  if (!accountConfirmations || accountConfirmations.questionVersion !== OLD_CONFIRMATIONS_VERSION) return [];
  const { canStop, endable, answers = [] } = accountConfirmations;
  const narrows = canStop === true || answers.some(({ holds }) => holds === true);
  return [...(endable === true ? (["AGREED"] as const) : []), ...(narrows ? (["NOT_AGREED", "IN_DOUBT"] as const) : [])];
}

/** Another answer: the call stays what it was, and a sender that the new answer does not take is asked again. */
export function withAnswer(values: OldConfirmationsValues, answer: OldConfirmationsAnswer): OldConfirmationsValues {
  const { leadSentBy } = values;
  return { ...values, answer, leadSentBy: leadSentBy !== "" && SENDERS[answer].includes(leadSentBy) ? leadSentBy : "" };
}

/**
 * A manager was once convinced by an account of this lead, and a voice on the phone does not outweigh that. Not told counts as
 * the same.
 */
const callIsNotEnough = ({ accountConfirmations }: PaperCheckContext): boolean => accountConfirmations?.managerChecked !== false;
const needsMeeting = (values: OldConfirmationsValues, context: PaperCheckContext): boolean => values.answer === "AGREED" && callIsNotEnough(context);

/** A change of the call. Where a call is not enough for a yes, its time must not become that of a meeting by one press. */
export function withCall(values: OldConfirmationsValues, change: Partial<CallValues>, context: PaperCheckContext): OldConfirmationsValues {
  const other = values.method !== "" && change.method !== undefined && change.method !== values.method;
  return { ...values, ...change, ...(other && callIsNotEnough(context) ? { contactedAt: "", numbers: [] } : {}) };
}

/** What is still needed before the answer can be sent; a doubt needs no call. */
export function oldConfirmationsMissing(values: OldConfirmationsValues, context: PaperCheckContext): OldConfirmationsPart[] {
  const { answer, method, numbers } = values;
  if (answer === "") return ["answer"];
  const spoke = answer !== "IN_DOUBT";
  // Where only a meeting serves, no number is asked for: that is said when the answer is sent.
  const call = spoke && method === "CALL" && !needsMeeting(values, context);
  const missing: Record<OldConfirmationsPart, boolean> = {
    answer: false,
    confirmedBy: values.confirmedBy === "",
    method: spoke && method === "",
    contactedAt: spoke && values.contactedAt === "",
    leadSentBy: values.leadSentBy === "",
    independentNumber: call && answer === "AGREED" && !numbers.includes("ORIGINAL_DOCUMENT_PHONE") && !leadPhoneServes(values, context),
    number: call && answer === "NOT_AGREED" && numbers.length === 0,
    basis: cleanText(values.basis) === "",
  };
  return (Object.keys(missing) as OldConfirmationsPart[]).filter((part) => missing[part]);
}

/** Of the two limits in the past the later one is named, so that nobody corrects a time twice. */
function timeProblem(value: string, now: number, callAfter: string | null | undefined): OldConfirmationsProblems["contactedAt"] {
  const instant = instantOf(value);
  if (instant === null) return "invalid";
  const time = Date.parse(instant);
  const oldest = now - DAY_MS;
  if (time > now) return "future";
  const after = callAfter ? Date.parse(callAfter) : null;
  if (after !== null && after >= oldest) return time <= after ? "notAfter" : undefined;
  return time < oldest ? "tooOld" : undefined;
}

/** What is wrong with the values that were given; `now` in milliseconds. A no and a doubt only narrow, so they ask less. */
export function oldConfirmationsProblems(values: OldConfirmationsValues, context: PaperCheckContext, now: number): OldConfirmationsProblems {
  const problems: OldConfirmationsProblems = {};
  if (values.answer !== "IN_DOUBT") {
    if (needsMeeting(values, context) && values.method === "CALL") problems.method = "meeting";
    const time = timeProblem(values.contactedAt, now, values.answer === "AGREED" ? context.accountConfirmations?.callAfter : null);
    if (time !== undefined) problems.contactedAt = time;
  }
  const basis = textProblem(values.basis, REASON_MAX);
  if (basis !== null) problems.basis = basis;
  return problems;
}

/** The body of checked values: a field that does not belong to the answer is left out, because the server refuses it. */
export function oldConfirmationsBody(values: OldConfirmationsValues, context: PaperCheckContext): OldConfirmationsInput {
  const { answer, method, numbers } = values;
  const used = CHECK_NUMBERS.filter((name) => (name === "LEAD_PHONE" && answer === "AGREED" ? leadPhoneServes(values, context) : numbers.includes(name)));
  return {
    proofId: context.proofId ?? "",
    answer: answer as OldConfirmationsAnswer,
    confirmedBy: values.confirmedBy as OldConfirmationsInput["confirmedBy"],
    ...(answer === "IN_DOUBT" ? {} : { method: method as CheckMethod, contactedAt: localInputToInstant(values.contactedAt) }),
    ...(answer !== "IN_DOUBT" && method === "CALL" ? { numbersUsed: used } : {}),
    leadSentBy: values.leadSentBy as RefusalLeadSender,
    questionVersion: OLD_CONFIRMATIONS_VERSION,
    basis: cleanText(values.basis),
  };
}

/**
 * What was typed, beside a new read: beside other evidence nothing stays, nor where this person is told nothing any more;
 * beside a changed record the numbers go.
 */
export function oldConfirmationsAfterRead(
  values: OldConfirmationsValues,
  before: Pick<PaperCheckContext, "proofId" | "landlordVersion"> | null,
  context: PaperCheckContext,
): OldConfirmationsValues {
  if (before === null) return values;
  if (before.proofId !== context.proofId || !context.accountConfirmations) return EMPTY_OLD_CONFIRMATIONS;
  const { answer } = values;
  return {
    ...values,
    answer: answer !== "" && offeredAnswers(context).includes(answer) ? answer : "",
    numbers: before.landlordVersion === context.landlordVersion ? values.numbers : [],
  };
}
