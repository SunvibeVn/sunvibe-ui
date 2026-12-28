import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { takedownReasonSchema } from "../schemas/stop-reason.schema";
import type { TakedownBody } from "../services/stop-api";
import type { ListingStateChange } from "../types";

import { fieldErrorsOf } from "./form-state";
import { type StopOutcome, stopOutcomeOf } from "./pause-flow";
import { type StopReasonValues, stopRequestBody } from "./stop-form";

export type TakedownFlowDeps = { takeDown(listingId: string, body: TakedownBody): Promise<ApiResult<ListingStateChange>> };

/**
 * Urgently unpublishes an Unpublished, Published or Paused listing once (listing-publish US-8 AC-3, E06S8-D3): the
 * values are checked with the form's schema first, then one POST with the data version, the safety group and the note
 * as typed. The server decides who may and on which state.
 */
export async function runTakedown(
  deps: TakedownFlowDeps,
  input: { listingId: string; values: StopReasonValues; dataVersion: number },
): Promise<StopOutcome | UnsureOutcome> {
  const parsed = takedownReasonSchema.safeParse(input.values);
  if (!parsed.success) return { kind: "fields", fieldErrors: fieldErrorsOf(parsed.error) };
  return runWrite(() => deps.takeDown(input.listingId, stopRequestBody(parsed.data, input.dataVersion)), stopOutcomeOf);
}
