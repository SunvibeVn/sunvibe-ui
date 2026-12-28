import { callApi, type ApiResult } from "@/features/auth/client";

import type {
  IntakeBlock,
  IntakeLandlord,
  LandlordEvidenceInput,
  PaperCancellationInput,
  PaperCheckContext,
  PaperCheckInput,
  PaperRefusalInput,
} from "../types";

import type { IntakeDeps } from "./intake-api";

// The landlord who signs on paper only (property-create paper owner 7.1, 7.2). A name, a phone and a file reference travel in
// bodies alone: an address holds the lead's id and nothing else.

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

/** GET what a checker needs; an access log row for each read, and one for a refusal of somebody who may not check. */
export function getPaperCheckContext(leadId: string, deps: IntakeDeps = DEFAULT_DEPS): Promise<ApiResult<PaperCheckContext>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check-context", { params: { path: { leadId } } }),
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
