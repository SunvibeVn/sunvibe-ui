import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { recordPhotoConsentWithdrawal } from "../services/agreement-api";
import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import { type StopOutcome, stopOutcomeOf } from "./suspension-flow";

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
 * Records a photo withdrawal once (brokerage-agreement US-7 AC-1, BR-9) with the body the form built and no data version
 * (S9b-D6). A busy server or an unknown outcome as `runWrite` reads it (S9b-D15); any other answer as the stops read it. No
 * private value is part of an outcome (BR-17).
 */
export async function sendPhotoConsentWithdrawal(
  agreementId: string,
  body: BrokerageAgreementPhotoConsentWithdrawalRequest,
  deps: PhotoConsentWithdrawalFlowDeps = DEFAULT_DEPS,
): Promise<StopOutcome | UnsureOutcome> {
  return runWrite(() => deps.recordPhotoConsentWithdrawal(agreementId, body), stopOutcomeOf);
}
