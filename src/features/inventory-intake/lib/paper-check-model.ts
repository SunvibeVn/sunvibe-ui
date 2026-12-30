import type { IntakeBlock, PaperCheckContext, PaperCheckSignals } from "../types";

import type { IntakeViewer } from "./intake-viewer";
import type { IntakeKey } from "./labels";
import { SCRIPT_VERSION } from "./paper-check-form";

// What a checker sees of evidence on paper (property-create paper owner 4.4, 5.2, 7.2). The server decides; the hints are
// there so that nobody calls a landlord in vain (PL-29).

/**
 * On every row on paper, whatever its state: evidence of an earlier intake can still be refused and a dead acceptance
 * cancelled (P7-D6). Whether this person had a part in the lead is known to the server alone.
 */
export function readsPaperCheck(block: Pick<IntakeBlock, "ownerPath">, viewer: IntakeViewer): boolean {
  return block.ownerPath === "PAPER" && viewer.checker === true && !viewer.assignee;
}

export type CheckHint =
  | "accepted"
  | "acceptedForGood"
  | "earlierIntake"
  | "stopped"
  | "storedPhone"
  | "recheck"
  | "gate"
  | "authorization"
  | "phoneChanged"
  | "noAnswer"
  | "scriptChanged"
  /** No obstacle: a case answer tied the evidence to this record, so the record's number counts and the typed one does not (PL-40). */
  | "bound"
  /** No obstacle either: a manager corrected accepted evidence, and nobody typed a number for it (BR-29, 4.4). */
  | "corrected"
  | "refusalUsed";

/** The typed number is not compared: an answer named the record, or a manager corrected the evidence without a number (4.4). */
export const countsRecordPhone = ({ boundByAnswer, correction }: PaperCheckContext): boolean => boundByAnswer === true || correction === true;

/** What keeps the evidence from being accepted now. A fact the server did not state counts as the closed one. */
function obstacles(context: PaperCheckContext): CheckHint[] {
  if (context.onCurrentIntake !== true) return ["earlierIntake"];
  const stopped = context.stopped !== false;
  const storedPhone = context.storedPhoneNotAccepted !== false;
  const bound = countsRecordPhone(context);
  // Such evidence is accepted with the number of the record: without one, the contact has to be settled first.
  const noPhone = bound && !context.storedPhone && !stopped && !storedPhone;
  const recheck = context.recheckDue !== false || noPhone;
  const { documentType } = context;
  const found: Partial<Record<CheckHint, boolean>> = {
    stopped,
    // One reason to refuse is named: the first of these stands before the others.
    storedPhone: storedPhone && !stopped,
    recheck,
    gate: context.gateReady !== true,
    authorization: documentType !== "TITLE_CERTIFICATE" && documentType !== "SALE_CONTRACT",
    phoneChanged: (context.phoneDiffers !== false || !context.storedPhone) && !bound && !stopped && !storedPhone && !recheck,
    noAnswer: context.leadPhoneReason === "NO_ANSWER",
    scriptChanged: context.questionVersion !== SCRIPT_VERSION,
  };
  return (Object.keys(found) as CheckHint[]).filter((hint) => found[hint] === true);
}

/**
 * The last stop on any property of the landlord, where it is later than the time that counts for this lead: a lead without a
 * result may still link to that property, and then needs a call after that stop too (7.2). Null where it says nothing new.
 */
export function laterStop({ earliestContactAfter, latestStopOnAnyHome }: PaperCheckContext): string | null {
  if (!latestStopOnAnyHome) return null;
  return earliestContactAfter && Date.parse(latestStopOnAnyHome) <= Date.parse(earliestContactAfter) ? null : latestStopOnAnyHome;
}

export function canAccept(context: PaperCheckContext): boolean {
  return context.recheckOnly !== true && context.accepted === false && obstacles(context).length === 0;
}

/**
 * Only while nothing was built with it: a completed intake keeps the evidence it was completed with (4.4, "Cancel"). Of an
 * earlier intake the context does not tell; `keptProofId` is the evidence whose cancellation the server refused for that.
 */
export function canCancel(context: PaperCheckContext, block: IntakeBlock, keptProofId: string | null = null): boolean {
  if (context.recheckOnly === true || context.accepted !== true || (keptProofId !== null && context.proofId === keptProofId)) return false;
  return !(block.status === "COMPLETED" && context.onCurrentIntake !== false);
}

/** What a checker has to know before anything else, first things first. */
export function checkHints(context: PaperCheckContext, block: IntakeBlock, keptProofId: string | null = null): CheckHint[] {
  // This person may check the contact alone: a null about the evidence is then not "none" (PL-45).
  if (context.recheckOnly === true) return [];
  // Beside the form of a recheck "it can only be cancelled" would be wrong.
  if (context.accepted === true && recheckView(context).kind === "form") return [];
  if (context.accepted === true) return [canCancel(context, block, keptProofId) ? "accepted" : "acceptedForGood"];
  const found = obstacles(context);
  const hints: CheckHint[] = found.length === 0 && countsRecordPhone(context) ? [context.correction === true ? "corrected" : "bound"] : found;
  return context.countingRefusalUsed === true ? [...hints, "refusalUsed"] : hints;
}

export type RecheckView =
  | { kind: "none" }
  /** This person had a part in the landlord's record. */
  | { kind: "notAllowed" }
  | { kind: "form" }
  /** The lead's accepted evidence of the same landlord, which the check names. */
  | { kind: "acceptedOne"; proofId: string }
  | { kind: "elsewhere" };

/**
 * Where a changed contact is checked, seen from the evidence on screen (4.6). The command takes accepted evidence of this lead
 * for this landlord, dead or alive; accepted evidence of another landlord is no way there (PL-46).
 */
export function recheckView({ recheck, accepted, otherEvidence }: PaperCheckContext): RecheckView {
  if (!recheck) return { kind: "none" };
  if (recheck.mayRecheck !== true) return { kind: "notAllowed" };
  if (accepted === true) return { kind: "form" };
  const proofId = (otherEvidence ?? []).find((other) => other.accepted === true && other.sameRecord === true)?.proofId;
  return proofId === undefined ? { kind: "elsewhere" } : { kind: "acceptedOne", proofId };
}

/**
 * Whether this evidence can take back the lead's phone: it was dropped with a release of the landlord on screen. Without one
 * another landlord of the lead gave it up, and only evidence of that one takes it back (E-18). Whoever may not check the
 * record may not do this either, so where the server says so there is no form to be refused.
 */
export function offersTakeBack({ recheckOnly, leadPhoneReason, recheck, phoneReleases }: PaperCheckContext): boolean {
  if (recheck && recheck.mayRecheck !== true) return false;
  const reason = recheckOnly === true ? recheck?.leadPhoneReason : leadPhoneReason;
  return reason === "DROPPED" && (phoneReleases?.newest ?? []).length > 0;
}

/**
 * What to do when the person is right and the name is not: the record of a landlord with accepted evidence keeps its name, so
 * a manager corrects it; a new one takes the name that was typed, so the Sale records it again (BR-23). A server that does not
 * say which record it is leaves the names to tell, and two equal ones do not.
 */
export function wrongNameHint(context: PaperCheckContext): "known" | "new" | "newForAnother" | "unclear" {
  const { recordInUse } = context;
  if (typeof recordInUse !== "boolean" && context.nameDiffers !== true) return "unclear";
  if (recordInUse ?? context.nameAfterCheck === context.storedName) return "known";
  return context.countingRefusalUsed === true ? "newForAnother" : "new";
}

/** Refusals of a person who may not check or manage, or not any more: nothing that was read stays on their screen. */
export const NO_RIGHT: ReadonlySet<IntakeKey> = new Set(["errors.check-not-allowed-paper", "errors.check-not-allowed", "errors.forbidden", "paperCheck.cancelNotAllowed"]);

const SIGNALS: readonly (keyof PaperCheckSignals)[] = [
  "recordProofs",
  "recordRefusals",
  "recorderProofs",
  "recorderRefusals",
  "evidencesOnLead",
  "numbersOnLead",
  "staffPhonesRefusedOnLead",
  "otherIntakesWithFileReference",
  "otherOpenLeadsOfPhone",
  "otherOwnersOnPhone",
  "discardedRecordsWithPhone",
];

/** None when the server did not count for this person: a number would read as "nothing found" (PL-45). */
export function signalRows(context: Pick<PaperCheckContext, "signals" | "recheckOnly">): { key: IntakeKey; value: number }[] {
  if (context.recheckOnly === true) return [];
  return SIGNALS.map((name) => ({ key: `paperCheck.signals.${name}`, value: context.signals?.[name] ?? 0 }));
}
