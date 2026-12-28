import { callApi, type ApiResult } from "@/features/auth/client";

import type {
  IntakeBlock,
  IntakeLandlord,
  LandlordEvidenceInput,
  LandlordWithdrawalInput,
  LandlordWithdrawalResult,
  LandlordWithdrawals,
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

/** GET the landlord of this lead; the server writes an access log row for each read. */
export function getLandlord(leadId: string, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<IntakeLandlord>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord", { params: { path: { leadId } } }),
  );
}

/** GET what this person may record about a landlord who withdraws; it names nobody and is not logged (spec 5.1, 7.1). */
export function getLandlordWithdrawals(leadId: string, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<LandlordWithdrawals>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-withdrawals", { params: { path: { leadId } } }),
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
