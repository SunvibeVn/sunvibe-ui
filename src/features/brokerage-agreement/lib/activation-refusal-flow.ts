import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { refuseActivation as postRefusal } from "../services/agreement-api";
import type { ActivationRefusalType, BrokerageAgreementActivationRefusalRequest } from "../types";

import { noteAsSent, withinStopTextBound } from "./suspension-form";

/**
 * What one refusal of activation ended with, for the refusal dialog (brokerage-agreement E05-S6, spec section 6).
 * `recorded`: the refusal was stored; `refused`: the server refused the request.
 */
export type ActivationRefusalOutcome =
  | { kind: "recorded" }
  /**
   * `notIndependent`: the viewer drafted a version or is the lead's assignee; `reload`: the version no longer awaits
   * activation; `concurrent`: a change at the same time; `noteTooLong`: over the bound as sent, so nothing was sent;
   * `badNote`: the server refused the note's characters or length; `notFound`: unknown, not visible or a role that may
   * not decide.
   */
  | { kind: "refused"; reason: "notIndependent" | "reload" | "concurrent" | "noteTooLong" | "badNote" | "notFound" }
  | { kind: "failed"; correlationId?: string };

export type ActivationRefusalFlowDeps = {
  refuseActivation(agreementId: string, body: BrokerageAgreementActivationRefusalRequest): Promise<ApiResult<undefined>>;
};

const DEFAULT_DEPS: ActivationRefusalFlowDeps = { refuseActivation: (agreementId, body) => postRefusal(agreementId, body) };

const NOTE_FIELD = "note";

/**
 * Refuses the activation of the confirmed version once (brokerage-agreement US-3 AC-3, S6-D4) with the reason chosen
 * and the note as `noteAsSent` gives it, the server trimming and checking it; a blank one is sent as null
 * (E05S6-P9 (f)), one over the bound sends nothing. The answer is read by kind, status, `code` and field, never by
 * message: 204 → `recorded`; 403 `AGREEMENT_ACTIVATOR_NOT_INDEPENDENT` → `notIndependent`; 409
 * `AGREEMENT_NOT_AWAITING_ACTIVATION` → `reload`; 409 `CONCURRENT_MODIFICATION` → `concurrent`; 400 whose entries all
 * name `note` → `badNote`; 404 and 403 `FORBIDDEN` → `notFound`; a busy server or an unknown outcome as `runWrite`
 * reads it; any other answer → `failed` with its support code. The note is never part of an outcome (BR-17).
 */
export async function refuseActivation(
  agreementId: string,
  input: { versionNo: number; reasonType: ActivationRefusalType; noteText: string; dataVersion: number },
  deps: ActivationRefusalFlowDeps = DEFAULT_DEPS,
): Promise<ActivationRefusalOutcome | UnsureOutcome> {
  const note = input.noteText.trim() === "" ? null : noteAsSent(input.noteText);
  if (note !== null && !withinStopTextBound(note)) return { kind: "refused", reason: "noteTooLong" };
  const body = { expectedDataVersion: input.dataVersion, versionNo: input.versionNo, reasonType: input.reasonType, note };
  return runWrite(() => deps.refuseActivation(agreementId, body), refusalOutcomeOf);
}

/** Reads an answer that says what became of the request. */
function refusalOutcomeOf(result: ApiResult<undefined>): ActivationRefusalOutcome {
  if (result.ok) return { kind: "recorded" };
  if (result.kind !== "http") return { kind: "failed" };

  const { status, code, fieldErrors, correlationId } = result;
  if (status === 403 && code === "AGREEMENT_ACTIVATOR_NOT_INDEPENDENT") return { kind: "refused", reason: "notIndependent" };
  if (status === 409 && code === "AGREEMENT_NOT_AWAITING_ACTIVATION") return { kind: "refused", reason: "reload" };
  if (status === 409 && code === "CONCURRENT_MODIFICATION") return { kind: "refused", reason: "concurrent" };
  if (status === 400 && fieldErrors.length > 0 && fieldErrors.every((entry) => entry.field === NOTE_FIELD)) {
    return { kind: "refused", reason: "badNote" };
  }
  if (status === 404 || (status === 403 && code === "FORBIDDEN")) return { kind: "refused", reason: "notFound" };
  return correlationId === undefined ? { kind: "failed" } : { kind: "failed", correlationId };
}
