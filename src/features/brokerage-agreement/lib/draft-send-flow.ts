import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { submitDraft } from "../services/agreement-api";
import type { BrokerageAgreementDraftSubmissionRequest } from "../types";

import { type EligibilityKey, reasonText } from "./reason-text";
import { versionPartText } from "./version-part-text";

/** What one send of the draft ended with, for the send dialog (brokerage-agreement E05-S4, spec section 6). */
export type DraftSendOutcome =
  | { kind: "sent" }
  /** The version misses parts (S4-D5): one text per part, in the answer's order. */
  | { kind: "refused"; reason: "incomplete"; partKeys: EligibilityKey[] }
  /** The draft's basis cannot hold an agreement now: one text per reason group, in the answer's order. */
  | { kind: "refused"; reason: "notEligible"; groupKeys: EligibilityKey[] }
  /** Mandatory fees whose name is not in Vietnamese (D9-20): their places in the draft's list, from 1. */
  | { kind: "refused"; reason: "feeNames"; positions: number[] }
  | { kind: "refused"; reason: "notDraft" | "stale" | "sendingOff" | "notAssignee" | "notFound" }
  | { kind: "failed"; correlationId?: string };

export type DraftSendFlowDeps = {
  submitDraft(agreementId: string, body: BrokerageAgreementDraftSubmissionRequest): Promise<ApiResult<undefined>>;
};

const DEFAULT_DEPS: DraftSendFlowDeps = { submitDraft: (agreementId, body) => submitDraft(agreementId, body) };

const GROUP_PREFIX = "reasonGroups.";

const FEE_NAME_FIELD = /^terms\.mandatoryFees\[(\d+)\]\.name$/;

/**
 * The fees a 409 `AGREEMENT_FEE_NAME_NOT_ALLOWED` names, as a reader counts them: from 1, in the answer's order. The answer
 * names each by its field, `terms.mandatoryFees[i].name` with `i` from 0; an entry on another field is left out.
 */
export function feeNamePositions(fields: readonly string[]): number[] {
  return fields.flatMap((field) => {
    const index = FEE_NAME_FIELD.exec(field)?.[1];
    return index === undefined ? [] : [Number(index) + 1];
  });
}

/**
 * Sends the draft once with the data version the page read (brokerage-agreement S4-D2) and reads the answer by kind,
 * status and `code`, never by message (spec section 4, S4-D11): 204 → `sent`; 409 `AGREEMENT_VERSION_INCOMPLETE` →
 * `incomplete` with the part texts; 409 `AGREEMENT_FEE_NAME_NOT_ALLOWED` (D9-20) → `feeNames` with the fees' places; 409
 * `AGREEMENT_NOT_ELIGIBLE` → `notEligible` with the group texts; 409 `AGREEMENT_NOT_DRAFT` → `notDraft`; 409
 * `CONCURRENT_MODIFICATION`, a stale data version or a lost race alike → `stale`; 409 `AGREEMENT_SENDING_NOT_AVAILABLE`
 * (BR-19's switch off) → `sendingOff`; 403 `AGREEMENT_NOT_ASSIGNEE` → `notAssignee`; 404 and 403 `FORBIDDEN` →
 * `notFound`; a busy server or an unknown outcome as `runWrite` reads it; any other answer (400, no session) → `failed`
 * with its support code.
 */
export async function sendDraft(
  agreementId: string,
  dataVersion: number,
  deps: DraftSendFlowDeps = DEFAULT_DEPS,
): Promise<DraftSendOutcome | UnsureOutcome> {
  return runWrite(() => deps.submitDraft(agreementId, { expectedDataVersion: dataVersion }), sendOutcomeOf);
}

/** Reads an answer that says what became of the request. */
function sendOutcomeOf(result: ApiResult<undefined>): DraftSendOutcome {
  if (result.ok) return { kind: "sent" };
  if (result.kind !== "http") return { kind: "failed" };

  const { status, code, fieldErrors, correlationId } = result;
  if (status === 409 && code === "AGREEMENT_VERSION_INCOMPLETE") {
    return { kind: "refused", reason: "incomplete", partKeys: fieldErrors.map((entry) => versionPartText(entry.field)) };
  }
  if (status === 409 && code === "AGREEMENT_FEE_NAME_NOT_ALLOWED") {
    return { kind: "refused", reason: "feeNames", positions: feeNamePositions(fieldErrors.map((entry) => entry.field)) };
  }
  if (status === 409 && code === "AGREEMENT_NOT_ELIGIBLE") {
    const groupKeys = fieldErrors
      .filter((entry) => entry.field.startsWith(GROUP_PREFIX))
      .map((entry) => reasonText(entry.field.slice(GROUP_PREFIX.length)));
    return { kind: "refused", reason: "notEligible", groupKeys };
  }
  if (status === 409 && code === "AGREEMENT_NOT_DRAFT") return { kind: "refused", reason: "notDraft" };
  if (status === 409 && code === "CONCURRENT_MODIFICATION") return { kind: "refused", reason: "stale" };
  if (status === 409 && code === "AGREEMENT_SENDING_NOT_AVAILABLE") return { kind: "refused", reason: "sendingOff" };
  if (status === 403 && code === "AGREEMENT_NOT_ASSIGNEE") return { kind: "refused", reason: "notAssignee" };
  if (status === 404 || (status === 403 && code === "FORBIDDEN")) return { kind: "refused", reason: "notFound" };
  return correlationId === undefined ? { kind: "failed" } : { kind: "failed", correlationId };
}
