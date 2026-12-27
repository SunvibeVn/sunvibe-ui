import type { ApiResult } from "@/features/auth/client";
import { busyOf, type BusyWait } from "@/features/lead-shared";

import { recordPhotoConsentWithdrawal } from "../services/agreement-api";
import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import { type StopOutcome, stopOutcomeOf } from "./suspension-flow";

/**
 * What one record of a photo withdrawal ended with, for its dialog (brokerage-agreement US-7, S9b-D13, S9b-D15): an outcome
 * the stops share; `busy` (another change holds the rows: this request stored nothing, and says how long to wait); or
 * `unknown` (nobody can tell whether the record was stored, with the support code when the answer had one). No private
 * value is part of an outcome (BR-17).
 */
export type PhotoConsentWithdrawalOutcome =
  | StopOutcome
  | { kind: "busy"; wait: BusyWait }
  | { kind: "unknown"; correlationId?: string };

export type PhotoConsentWithdrawalFlowDeps = {
  recordPhotoConsentWithdrawal(
    agreementId: string,
    body: BrokerageAgreementPhotoConsentWithdrawalRequest,
  ): Promise<ApiResult<undefined>>;
};

const DEFAULT_DEPS: PhotoConsentWithdrawalFlowDeps = {
  recordPhotoConsentWithdrawal: (agreementId, body) => recordPhotoConsentWithdrawal(agreementId, body),
};

/**
 * Records a photo withdrawal once (brokerage-agreement US-7 AC-1, BR-9) with the body the form built, no data version
 * (S9b-D6), and never throws. The busy answer is read first; then no answer, a call that throws and every other server
 * error are `unknown`; any other answer reads as the stops read it.
 */
export async function sendPhotoConsentWithdrawal(
  agreementId: string,
  body: BrokerageAgreementPhotoConsentWithdrawalRequest,
  deps: PhotoConsentWithdrawalFlowDeps = DEFAULT_DEPS,
): Promise<PhotoConsentWithdrawalOutcome> {
  let result: ApiResult<undefined>;
  try {
    result = await deps.recordPhotoConsentWithdrawal(agreementId, body);
  } catch {
    return { kind: "unknown" };
  }
  const { busy } = busyOf(result);
  if (busy !== undefined) return { kind: "busy", wait: busy };
  if (!result.ok && result.kind === "network") return { kind: "unknown" };
  if (!result.ok && result.kind === "http" && result.status >= 500) {
    const { correlationId } = result;
    return correlationId === undefined ? { kind: "unknown" } : { kind: "unknown", correlationId };
  }
  return stopOutcomeOf(result);
}
