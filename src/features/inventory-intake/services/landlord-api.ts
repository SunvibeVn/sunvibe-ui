import { callApi, type ApiResult } from "@/features/auth/client";

import type {
  IntakeBlock,
  IntakeLandlord,
  LandlordContactCheckInput,
  LandlordContactInput,
  LandlordCorrectionInput,
  LandlordEvidenceInput,
  LandlordLeadPhoneInput,
  LandlordReleaseInput,
  LandlordWithdrawalInput,
  LandlordWithdrawalResult,
  LandlordWithdrawals,
  OldConfirmationsInput,
  PaperCancellationInput,
  PaperCheckContext,
  PaperCheckInput,
  PaperRefusalInput,
} from "../types";

import type { IntakeDeps } from "./intake-api";

// The landlord who signs on paper only (property-create paper owner 7.1, 7.2). A name, a phone and a file reference travel in
// bodies alone: an address holds the lead's id and, for one evidence of it, the id of that evidence.

const DEFAULT_DEPS: IntakeDeps = { callApi };

/** PUT what the landlord's paper says; it waits for an independent check, and the answer says nothing about the landlord. */
export function putLandlordEvidence(
  leadId: string,
  input: LandlordEvidenceInput,
  deps: IntakeDeps = DEFAULT_DEPS,
): Promise<ApiResult<IntakeBlock>> {
  return deps.callApi((client) =>
    client.PUT("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-evidence", {
      params: { path: { leadId } },
      body: input,
    }),
  );
}

/**
 * GET the landlord of this lead; the server writes an access log row for each read. `proofId` names accepted evidence of the
 * lead that speaks for another landlord than the one of now (PL-46).
 */
export function getLandlord(leadId: string, deps: IntakeDeps = DEFAULT_DEPS, proofId?: string): Promise<ApiResult<IntakeLandlord>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord", { params: { path: { leadId }, ...(proofId === undefined ? {} : { query: { proofId } }) } }),
  );
}

/** POST what the paper of accepted evidence says after all; answers the block, whose new evidence waits for a check (BR-29). */
export function correctLandlordEvidence(leadId: string, input: LandlordCorrectionInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeBlock>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-evidence/corrections", { params: { path: { leadId } }, body: input }),
  );
}

/** PUT a new name or number. It waits for somebody else's check, and every home of the landlord pauses until then (4.6). */
export function changeLandlordContact(leadId: string, input: LandlordContactInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeLandlord>> {
  return deps.callApi((client) =>
    client.PUT("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord/contact", { params: { path: { leadId } }, body: input }),
  );
}

/** POST that the number is not the landlord's any more: the record loses it, and another landlord may have it (E-18). */
export function releaseLandlordPhone(leadId: string, input: LandlordReleaseInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeLandlord>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord/phone-release", { params: { path: { leadId } }, body: input }),
  );
}

/** GET what this person may record about a landlord who withdraws; it names nobody and is not logged (spec 5.1, 7.1). */
export function getLandlordWithdrawals(leadId: string, deps: IntakeDeps = DEFAULT_DEPS, proofId?: string): Promise<ApiResult<LandlordWithdrawals>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-withdrawals", { params: { path: { leadId }, ...(proofId === undefined ? {} : { query: { proofId } }) } }),
  );
}

/** POST a withdrawal: it takes effect at once, and the same one again is never refused for being a repeat (spec 4.7). */
export function recordLandlordWithdrawal(
  leadId: string,
  input: LandlordWithdrawalInput,
  deps: IntakeDeps = DEFAULT_DEPS,
): Promise<ApiResult<LandlordWithdrawalResult>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-withdrawals", {
      params: { path: { leadId } },
      body: input,
    }),
  );
}

/** POST that a number dropped with a release is the lead's own after all: it counts again for this landlord (E-18, 4.6). */
export function restoreLeadPhone(leadId: string, input: LandlordLeadPhoneInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeLandlord>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord/lead-phone-restoration", { params: { path: { leadId } }, body: input }),
  );
}

/** POST a check of a changed contact by somebody with no part in it, or that staff sent this lead (BR-29, 4.6). */
export function checkLandlordContact(leadId: string, input: LandlordContactCheckInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeLandlord>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord/contact-check", { params: { path: { leadId } }, body: input }),
  );
}

/**
 * GET what a checker needs; an access log row for each read, and one for a refusal of somebody who may not check. The server
 * picks the evidence, unless `proofId` names another one of the lead.
 */
export function getPaperCheckContext(
  leadId: string,
  deps: IntakeDeps = DEFAULT_DEPS,
  proofId?: string,
): Promise<ApiResult<PaperCheckContext>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check-context", {
      params: { path: { leadId }, ...(proofId === undefined ? {} : { query: { proofId } }) },
    }),
  );
}

export function acceptPaper(leadId: string, input: PaperCheckInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeBlock>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check", {
      params: { path: { leadId } },
      body: input,
    }),
  );
}

export function refusePaper(leadId: string, input: PaperRefusalInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeBlock>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check/refusal", {
      params: { path: { leadId } },
      body: input,
    }),
  );
}

/**
 * POST what the landlord says about the accounts that once confirmed this lead: one answer for all of them (PL-49). The block
 * that comes back says nothing of it; the check context shows it.
 */
export function answerOldConfirmations(leadId: string, input: OldConfirmationsInput, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeBlock>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check/old-confirmations", {
      params: { path: { leadId } },
      body: input,
    }),
  );
}

/** POST the end of an acceptance that was tied to the wrong person (spec 4.4). */
export function cancelPaperAcceptance(
  leadId: string,
  input: PaperCancellationInput,
  deps: IntakeDeps = DEFAULT_DEPS,
): Promise<ApiResult<IntakeBlock>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check/cancellation", {
      params: { path: { leadId } },
      body: input,
    }),
  );
}
