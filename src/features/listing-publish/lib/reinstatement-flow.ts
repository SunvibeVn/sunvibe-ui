import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { reinstatementSchema } from "../schemas/reinstatement.schema";
import type { ReinstatementBody } from "../services/stop-api";
import type { ListingStateChange } from "../types";

import { fieldErrorsOf } from "./form-state";
import { type StopOutcome, stopOutcomeOf } from "./pause-flow";
import { type ReinstatementValues, reinstatementRequestBody } from "./reinstatement-form";

export type ReinstatementFlowDeps = { reinstate(listingId: string, body: ReinstatementBody): Promise<ApiResult<ListingStateChange>> };

/**
 * Reinstates an Urgently unpublished listing once (listing-publish US-8 AC-4, E-14): the note is checked with the form's
 * schema first, then one POST with the data version and the note as typed. The server decides the reviewer's
 * independence: a 403 `REVIEWER_NOT_INDEPENDENT` lists its reasons (E06S8-D12).
 */
export async function runReinstatement(
  deps: ReinstatementFlowDeps,
  input: { listingId: string; values: ReinstatementValues; dataVersion: number },
): Promise<StopOutcome | UnsureOutcome> {
  const parsed = reinstatementSchema.safeParse(input.values);
  if (!parsed.success) return { kind: "fields", fieldErrors: fieldErrorsOf(parsed.error) };
  return runWrite(() => deps.reinstate(input.listingId, reinstatementRequestBody(parsed.data, input.dataVersion)), stopOutcomeOf);
}
