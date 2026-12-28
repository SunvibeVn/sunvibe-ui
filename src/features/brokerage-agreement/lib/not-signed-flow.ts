import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { recordNotSigned } from "../services/agreement-api";
import type { BrokerageAgreementNotSignedRequest } from "../types";

import { noteAsSent, withinStopTextBound } from "./suspension-form";

/** What one "Owner did not sign" ended with, for its dialog (brokerage-agreement E05-S11, spec section 6). */
export type NotSignedOutcome =
  | { kind: "recorded" }
  /**
   * `reload`: the version changed or no longer awaits its signed agreement (the page is out of date);
   * `reasonTooLong`: over the bound as sent, so nothing was sent; `badReason`: the server refused the reason's
   * characters or length; `notAssignee`: the viewer is not the lead's assigned Sale; `notFound`: unknown or not visible.
   */
  | { kind: "refused"; reason: "reload" | "reasonTooLong" | "badReason" | "notAssignee" | "notFound" }
  | { kind: "failed"; correlationId?: string };

export type NotSignedFlowDeps = {
  recordNotSigned(agreementId: string, body: BrokerageAgreementNotSignedRequest): Promise<ApiResult<undefined>>;
};

const DEFAULT_DEPS: NotSignedFlowDeps = { recordNotSigned: (agreementId, body) => recordNotSigned(agreementId, body) };

const REASON_FIELD = "reason";

/**
 * Records once that the owner did not sign the version locked for signing (brokerage-agreement US-2 AC-3, S11-D5), with
 * the reason as `noteAsSent` gives it, the server trimming and checking it; a blank one is not sent (UF-3), and one
 * over the bound sends nothing. The answer is read by kind, status, `code` and field, never by message (UF-8): 204 →
 * `recorded`; 409 `AGREEMENT_NOT_AWAITING_PAPER_RECORD` or `CONCURRENT_MODIFICATION` → `reload`; 400 whose entries
 * all name `reason` →
 * `badReason`; 403 `AGREEMENT_ASSIGNEE_ONLY` → `notAssignee`; 404 and 403 `FORBIDDEN` → `notFound`; a busy server or an
 * unknown outcome as `runWrite` reads it; any other answer → `failed` with its support code. The reason is never part of an outcome (BR-17).
 */
export async function submitNotSigned(
  agreementId: string,
  input: { versionNo: number; dataVersion: number; reasonText: string },
  deps: NotSignedFlowDeps = DEFAULT_DEPS,
): Promise<NotSignedOutcome | UnsureOutcome> {
  const body: BrokerageAgreementNotSignedRequest = { expectedDataVersion: input.dataVersion, versionNo: input.versionNo };
  if (input.reasonText.trim() !== "") body.reason = noteAsSent(input.reasonText);
  if (body.reason != null && !withinStopTextBound(body.reason)) return { kind: "refused", reason: "reasonTooLong" };
  return runWrite(() => deps.recordNotSigned(agreementId, body), notSignedOutcomeOf);
}

/** Reads an answer that says what became of the request. */
function notSignedOutcomeOf(result: ApiResult<undefined>): NotSignedOutcome {
  if (result.ok) return { kind: "recorded" };
  if (result.kind !== "http") return { kind: "failed" };

  const { status, code, fieldErrors, correlationId } = result;
  if (status === 409 && (code === "AGREEMENT_NOT_AWAITING_PAPER_RECORD" || code === "CONCURRENT_MODIFICATION")) {
    return { kind: "refused", reason: "reload" };
  }
  if (status === 400 && fieldErrors.length > 0 && fieldErrors.every((entry) => entry.field === REASON_FIELD)) {
    return { kind: "refused", reason: "badReason" };
  }
  if (status === 403 && code === "AGREEMENT_ASSIGNEE_ONLY") return { kind: "refused", reason: "notAssignee" };
  if (status === 404 || (status === 403 && code === "FORBIDDEN")) return { kind: "refused", reason: "notFound" };
  return correlationId === undefined ? { kind: "failed" } : { kind: "failed", correlationId };
}
