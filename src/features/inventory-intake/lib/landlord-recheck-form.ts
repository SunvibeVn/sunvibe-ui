import type { LandlordContactCheckInput, PaperCheckContext } from "../types";

import { cleanText, REASON_MAX, textProblem } from "./intake-text";
import {
  acceptanceBody,
  type AcceptancePart,
  type AcceptanceProblems,
  acceptanceProblems,
  type AcceptanceValues,
  EMPTY_ACCEPTANCE,
  missingParts,
  SCRIPT_VERSION,
} from "./paper-check-form";

// What somebody states who checks a changed contact (property-create paper owner 4.6, BR-29). The rules are those of an
// acceptance, about another number: the one that is in use after this check. The server stays the authority.

export type RecheckOutcome = LandlordContactCheckInput["outcome"];
export type RecheckValues = AcceptanceValues & { outcome: RecheckOutcome | "" };
export type RecheckPart = AcceptancePart | "outcome";

export const EMPTY_RECHECK: RecheckValues = { ...EMPTY_ACCEPTANCE, outcome: "" };

/** Why an outcome cannot be chosen now; each is said before anybody calls. */
export type RecheckObstacle = "newPhone" | "oldPhone" | "noPhone" | "noAnswer" | "scriptChanged";

/** The outcomes that the server would take, and what closes the others. A fact it did not state counts as the closed one. */
export function recheckOffer(context: PaperCheckContext): { outcomes: RecheckOutcome[]; obstacles: RecheckObstacle[] } {
  const { pendingName, pendingPhone, storedPhone } = context;
  if (context.recheck?.leadPhoneReason === "NO_ANSWER") return { outcomes: ["STAFF_SENT_LEAD"], obstacles: ["noAnswer"] };
  if (context.questionVersion !== SCRIPT_VERSION) return { outcomes: ["STAFF_SENT_LEAD"], obstacles: ["scriptChanged"] };
  const newPhone = Boolean(pendingPhone) && context.pendingPhoneNotAccepted !== false;
  const oldPhone = Boolean(storedPhone) && context.storedPhoneNotAccepted !== false;
  const keeps = Boolean(storedPhone) && !oldPhone;
  // A new name alone goes with the number of the record.
  const uses = pendingPhone ? !newPhone : Boolean(pendingName) && keeps;
  const obstacles: Partial<Record<RecheckObstacle, boolean>> = { newPhone, oldPhone, noPhone: !pendingPhone && !storedPhone };
  return {
    outcomes: [...(uses ? (["NEW_CONTACT"] as const) : []), ...(keeps ? (["CHECKED_CONTACT"] as const) : []), "STAFF_SENT_LEAD"],
    obstacles: (Object.keys(obstacles) as RecheckObstacle[]).filter((obstacle) => obstacles[obstacle]),
  };
}

/**
 * The context as the rules of a call read it, for the contact that this outcome leaves in use. Whether the lead's phone may
 * serve is what `recheck` says: the field beside it is about the evidence.
 */
export function recheckContext(context: PaperCheckContext, outcome: RecheckValues["outcome"]): PaperCheckContext {
  const { recheck, pendingName, pendingPhone } = context;
  const changes = outcome === "NEW_CONTACT";
  const newPhone = changes && Boolean(pendingPhone);
  return {
    ...context,
    storedPhone: newPhone ? pendingPhone : context.storedPhone,
    nameAfterCheck: changes && pendingName ? pendingName : context.storedName,
    sameAsLeadPhone: newPhone ? recheck?.newPhoneSameAsLeadPhone === true : context.sameAsLeadPhone,
    leadPhoneUsable: recheck?.leadPhoneUsable === true,
    leadPhoneReason: recheck?.leadPhoneReason,
    earliestContactAfter: recheck?.earliestContactAfter,
    // Questions about stopped homes belong to evidence.
    returnAfterWithdrawal: null,
    landlordStoppedBefore: null,
    latestStopOnAnyHome: null,
  };
}

/** Another outcome names another number, and can name another person: what was ticked about the first is not said of it. */
export function withOutcome(values: RecheckValues, outcome: RecheckOutcome): RecheckValues {
  if (values.outcome === outcome) return values;
  return { ...values, outcome, numbers: values.numbers.filter((name) => name !== "LANDLORD_PHONE"), nameMatchesPaper: false };
}

/** What is still needed before it can be sent; that staff sent the lead needs a reason alone. */
export function recheckMissing(values: RecheckValues, context: PaperCheckContext): RecheckPart[] {
  if (values.outcome === "") return ["outcome"];
  if (values.outcome === "STAFF_SENT_LEAD") return cleanText(values.basis) === "" ? ["basis"] : [];
  return missingParts(values, recheckContext(context, values.outcome));
}

export function recheckProblems(values: RecheckValues, context: PaperCheckContext, now: number): AcceptanceProblems {
  if (values.outcome !== "STAFF_SENT_LEAD") return acceptanceProblems(values, now, context.recheck?.earliestContactAfter);
  const basis = textProblem(values.basis, REASON_MAX);
  return basis === null ? {} : { basis };
}

/** The body of checked values; the context is that of the accepted evidence which the check names. */
export function recheckBody(values: RecheckValues, context: PaperCheckContext): LandlordContactCheckInput {
  const named = { proofId: context.proofId ?? "", landlordVersion: context.landlordVersion ?? 0, outcome: values.outcome as RecheckOutcome };
  if (values.outcome === "STAFF_SENT_LEAD") return { ...named, basis: cleanText(values.basis) };
  const { method, contactedAt, numbersUsed, leadSentBy, nameMatchesPaper, questionVersion, basis } = acceptanceBody(
    values,
    recheckContext(context, values.outcome),
  );
  return { ...named, method, contactedAt, ...(numbersUsed ? { numbersUsed } : {}), leadSentBy, nameMatchesPaper, questionVersion, basis };
}

/** What was typed, beside a new read: beside other evidence the reason alone stays, beside a changed record the ticks go. */
export function recheckAfterRead(
  values: RecheckValues,
  before: Pick<PaperCheckContext, "proofId" | "landlordVersion"> | null,
  context: PaperCheckContext,
): RecheckValues {
  if (before === null) return values;
  if (before.proofId !== context.proofId) return { ...EMPTY_RECHECK, basis: values.basis };
  const { outcome } = values;
  const kept = outcome !== "" && recheckOffer(context).outcomes.includes(outcome) ? outcome : "";
  const ticks = before.landlordVersion === context.landlordVersion ? {} : { numbers: [], nameMatchesPaper: false };
  return { ...values, ...ticks, outcome: kept };
}
