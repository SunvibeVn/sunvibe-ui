import type { IntakeBlock, PaperDocumentType, PaperOwnerState, PaperRefusalReason } from "../types";

import type { IntakeMessage } from "./intake-command";
import { paperState, takesEvidence } from "./intake-steps";
import { INTAKE_STATUS_LABEL, type IntakeKey, labelOf, READINESS_REASON_LABEL } from "./labels";

// The words of the paper path (property-create paper owner 5.3, US-11 AC-4). The account path keeps its own: every function
// here answers today's key unless the block is on paper. No text says that an owner is verified, and none tells the Sale more
// about a landlord than that a manager has to look.

export const DOCUMENT_TYPE_LABEL: Record<PaperDocumentType, IntakeKey> = {
  TITLE_CERTIFICATE: "landlord.documentType.TITLE_CERTIFICATE",
  SALE_CONTRACT: "landlord.documentType.SALE_CONTRACT",
  AUTHORIZATION: "landlord.documentType.AUTHORIZATION",
};

const STATE_LABEL: Record<PaperOwnerState, IntakeKey> = {
  NONE: "landlord.state.NONE",
  CHECK_REQUIRED: "landlord.state.CHECK_REQUIRED",
  CHECKED: "landlord.state.CHECKED",
  REFUSED: "landlord.state.REFUSED",
  WITHDRAWN: "landlord.state.WITHDRAWN",
  STOPPED: "landlord.state.STOPPED",
  RECHECK_REQUIRED: "landlord.state.RECHECK_REQUIRED",
  PROPERTY_PAUSED: "landlord.state.PROPERTY_PAUSED",
  CASE_ANSWERED: "landlord.state.CASE_ANSWERED",
};

const NEXT: Record<Exclude<PaperOwnerState, "REFUSED" | "CHECKED">, IntakeKey> = {
  NONE: "landlord.next.NONE",
  CHECK_REQUIRED: "landlord.next.CHECK_REQUIRED",
  WITHDRAWN: "landlord.next.WITHDRAWN",
  STOPPED: "landlord.next.STOPPED",
  RECHECK_REQUIRED: "landlord.next.RECHECK_REQUIRED",
  PROPERTY_PAUSED: "landlord.next.PROPERTY_PAUSED",
  CASE_ANSWERED: "landlord.next.CASE_ANSWERED",
};

/** What the Sale reads of a refusal; the checker's note is never theirs. */
const REFUSED: Record<PaperRefusalReason, { detail: IntakeKey; next: IntakeKey }> = {
  DOCUMENT_MISMATCH: { detail: "landlord.refused.DOCUMENT_MISMATCH", next: "landlord.refusedNext.again" },
  // The number may stand in somebody else's record: a manager settles that before anything is recorded again (BR-23, E-18).
  OTHER_PERSON: { detail: "landlord.refused.OTHER_PERSON", next: "landlord.refusedNext.askManager" },
  LANDLORD_DENIED: { detail: "landlord.refused.LANDLORD_DENIED", next: "landlord.refusedNext.askManager" },
  OTHER: { detail: "landlord.refused.OTHER", next: "landlord.refusedNext.askManager" },
  OUT_OF_SCOPE: { detail: "landlord.refused.OUT_OF_SCOPE", next: "landlord.refusedNext.askManager" },
  DOCUMENT_MISSING: { detail: "landlord.refused.DOCUMENT_MISSING", next: "landlord.refusedNext.missing" },
  PHONE_OUTDATED: { detail: "landlord.refused.PHONE_OUTDATED", next: "landlord.refusedNext.phone" },
};

export type PaperStateText = { label: IntakeKey; detail: IntakeKey | null; next: IntakeKey };

/** What comes after an acceptance that stands. */
function nextAfterCheck(block: IntakeBlock): IntakeKey {
  // The case of this home was decided for the other intake (PL-37): only the managers' work or the lead's end moves it.
  if (block.caseState === "WAITING") return "landlord.checkedNext.held";
  if (block.status === "CASE_OPEN") return "landlord.checkedNext.case";
  if (block.status !== "COMPLETED") return "landlord.checkedNext.open";
  const reasons = block.readiness?.reasons ?? [];
  if (reasons.includes("OWNER_NOT_ELIGIBLE")) return "landlord.checkedNext.managerLooks";
  return reasons.includes("OWNER_NOT_CONFIRMED") ? "landlord.checkedNext.restore" : "landlord.checkedNext.nothing";
}

/** Next steps that offer the Sale nothing, so they hold behind a closed gate too. */
const OFFERS_NOTHING: ReadonlySet<IntakeKey> = new Set([
  "landlord.next.RECHECK_REQUIRED",
  "landlord.next.caseAnsweredCompleted",
  "landlord.checkedNext.nothing",
  "landlord.checkedNext.managerLooks",
]);

/** Where the landlord's paper stands, and what brings the intake on from there; behind a closed gate no form and no restoration does. */
export function paperStateText(block: IntakeBlock): PaperStateText {
  const text = textOfState(block);
  return block.gate?.ready === true || OFFERS_NOTHING.has(text.next) ? text : { ...text, next: "landlord.next.gateClosed" };
}

/**
 * The evidence has to be recorded again although its state alone says something else (P8-D17). No text says why: the
 * assignee must not learn it (PL-31). A paused home stays "may also wait" unless its own evidence ended (PL-48).
 */
function saysRecordAgain(block: IntakeBlock): boolean {
  // Asked as if the gate were open: `paperStateText` says by itself that nothing can be done behind a closed one.
  if (!takesEvidence({ ...block, gate: { ready: true } })) return false;
  const state = paperState(block);
  if (state === "CHECKED" || state === "RECHECK_REQUIRED") return true;
  return state === "PROPERTY_PAUSED" && block.status === "COMPLETED" && (block.readiness?.reasons ?? []).includes("OWNER_NOT_CONFIRMED");
}

function textOfState(block: IntakeBlock): PaperStateText {
  const state = paperState(block);
  const label = STATE_LABEL[state];
  if (saysRecordAgain(block)) return { label, detail: state === "CHECKED" ? "landlord.checkedMeans" : null, next: "landlord.next.again" };
  if (state === "REFUSED") {
    const reason = block.paperOwner?.refusalReason ?? "";
    // A reason this UI does not know yet reads as one without words.
    return { label, ...(Object.hasOwn(REFUSED, reason) ? REFUSED[reason as PaperRefusalReason] : { detail: null, next: "landlord.refusedNext.askManager" }) };
  }
  if (state === "CHECKED") return { label, detail: "landlord.checkedMeans", next: nextAfterCheck(block) };
  const completed = block.status === "COMPLETED";
  if (state === "CHECK_REQUIRED" && block.paperOwner?.documentType === "AUTHORIZATION") {
    return { label, detail: null, next: "landlord.next.authorization" };
  }
  if (state === "CHECK_REQUIRED" && completed) return { label, detail: null, next: "landlord.next.checkRequiredCompleted" };
  if (state === "CASE_ANSWERED" && completed) return { label, detail: null, next: "landlord.next.caseAnsweredCompleted" };
  return { label, detail: null, next: NEXT[state] };
}

/** The status of an intake; on paper the two owner statuses speak of the paper. */
export function statusKey(block: IntakeBlock): IntakeKey {
  if (block.ownerPath === "PAPER") {
    if (block.status === "AWAITING_OWNER") return "landlord.status.waiting";
    if (block.status === "OWNER_CONFIRMED") return paperState(block) === "CHECKED" ? "landlord.status.checked" : "landlord.status.held";
  }
  return INTAKE_STATUS_LABEL[block.status ?? "NONE"];
}

/** Why a result can't be used; null for a reason this UI does not know. */
export function readinessReasonKey(reason: string, block: Pick<IntakeBlock, "ownerPath">): IntakeKey | null {
  if (block.ownerPath === "PAPER") {
    if (reason === "OWNER_NOT_CONFIRMED") return "landlord.reasons.notConfirmed";
    if (reason === "OWNER_NOT_ELIGIBLE") return "landlord.reasons.notEligible";
  }
  return labelOf(READINESS_REASON_LABEL, reason);
}

/** The words of a refusal beside the block as it reads now: the refusal read it again, and what it says depends on it. */
export function messageKey(message: IntakeMessage, block: IntakeBlock): IntakeKey {
  if (block.ownerPath !== "PAPER" || message.key !== "errors.proof-required") return message.key;
  return paperState(block) === "CHECKED" && !takesEvidence(block) ? "errors.proof-required-manager" : "errors.proof-required-paper";
}
