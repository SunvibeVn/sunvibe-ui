import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { pauseReasonSchema } from "../schemas/stop-reason.schema";
import type { PauseBody } from "../services/stop-api";
import type { ListingStateChange } from "../types";

import { type FieldErrors, fieldErrorsOf } from "./form-state";
import type { ListingKey } from "./revision-text";
import { type StopReasonValues, stopRequestBody } from "./stop-form";
import { notEligibleKey, stopAnswer } from "./stop-text";

/**
 * A stop command's outcome (listing-publish E06-S8, spec section 6): `done` with the revision the try put live, or
 * none; `fields` with each field's problem, found by the form's schema before any request or answered by a 400 entry;
 * `notIndependent` with the reasons of a 403 `REVIEWER_NOT_INDEPENDENT`; `sentence` with its one sentence, whether the
 * page reads again and whether the dialog keeps what was typed; `silent` for a session answer, which shows nothing.
 */
export type StopOutcome =
  | { kind: "done"; wentLiveRevisionNo: number | null }
  | { kind: "fields"; fieldErrors: FieldErrors }
  | { kind: "notIndependent"; reasonKeys: ListingKey[] }
  | { kind: "sentence"; sentenceKey: ListingKey; reread: boolean; keepValues: boolean }
  | { kind: "silent" };

/** The 400 entries a dialog shows under their field; the server's fixed message is never shown. */
const FIELD_ENTRIES = ["reasonGroup", "note"] as const;
const REASON_ENTRY = "reasons.";

/** One command's answer as its outcome, read by status, `code` and the entries' fields, never by message (ADR-010). */
export function stopOutcomeOf(result: ApiResult<ListingStateChange>): StopOutcome {
  if (result.ok) return { kind: "done", wentLiveRevisionNo: result.data.wentLiveRevisionNo };
  if (result.kind === "signed-out" || result.kind === "unavailable") return { kind: "silent" };
  if (result.kind === "http" && result.status === 400) {
    const fieldErrors: FieldErrors = {};
    for (const { field } of result.fieldErrors) {
      if ((FIELD_ENTRIES as readonly string[]).includes(field)) fieldErrors[field] = field;
    }
    if (Object.keys(fieldErrors).length > 0) return { kind: "fields", fieldErrors };
  }
  if (result.kind === "http" && result.status === 403 && result.code === "REVIEWER_NOT_INDEPENDENT") {
    const reasonKeys = result.fieldErrors
      .filter(({ field }) => field.startsWith(REASON_ENTRY))
      .map(({ field }) => notEligibleKey(field.slice(REASON_ENTRY.length)));
    return { kind: "notIndependent", reasonKeys };
  }
  return { kind: "sentence", ...stopAnswer(result) };
}

export type PauseFlowDeps = { pause(listingId: string, body: PauseBody): Promise<ApiResult<ListingStateChange>> };

/**
 * Pauses a Published listing once (listing-publish US-8 AC-1, E06S8-D3): the values are checked with the form's schema
 * first and nothing is sent when it refuses them; else one POST with the controls read's data version, the group and
 * the note as typed. A busy server and an outcome nobody knows are read by `runWrite` (SV-523), here and in the other
 * three commands. The server decides who may pause and on which state.
 */
export async function runPause(
  deps: PauseFlowDeps,
  input: { listingId: string; values: StopReasonValues; dataVersion: number },
): Promise<StopOutcome | UnsureOutcome> {
  const parsed = pauseReasonSchema.safeParse(input.values);
  if (!parsed.success) return { kind: "fields", fieldErrors: fieldErrorsOf(parsed.error) };
  return runWrite(() => deps.pause(input.listingId, stopRequestBody(parsed.data, input.dataVersion)), stopOutcomeOf);
}
