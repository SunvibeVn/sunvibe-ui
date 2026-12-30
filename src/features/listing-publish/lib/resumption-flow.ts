import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import type { ListingStateChange } from "../types";

import { type StopOutcome, stopOutcomeOf } from "./pause-flow";

export type ResumptionFlowDeps = { resume(listingId: string, dataVersion: number): Promise<ApiResult<ListingStateChange>> };

/**
 * Resumes a Paused listing once (listing-publish US-8 AC-2): no reason (E06S8-D3), one POST with the controls read's
 * data version. A 200 may name the waiting Approved revision its try put live (US-5 AC-3, E06S8-D6).
 */
export async function runResumption(
  deps: ResumptionFlowDeps,
  input: { listingId: string; dataVersion: number },
): Promise<StopOutcome | UnsureOutcome> {
  return runWrite(() => deps.resume(input.listingId, input.dataVersion), stopOutcomeOf);
}
