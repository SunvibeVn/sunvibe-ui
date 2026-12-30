import type { ApiResult } from "@/features/auth/client";
import { unsureOf } from "@/features/lead-shared";

import { reviewDecisionSchema } from "../schemas/review-decision.schema";
import type { decideListingRevision } from "../services/review-api";
import type { ListingRevisionChange } from "../types";

import { type FieldErrors, type FormState, fieldErrorsOf, initialFormState, invalidState, successState } from "./form-state";
import { type DecisionFormValues, requestBody } from "./review-decision-form";
import { HANDLING_MISMATCH_KEY, ineligibilityKey } from "./review-text";
import type { ListingKey } from "./revision-text";

/** The refusals of a decision, each with its one sentence (spec section 6, E06S4-P13; then E06-S9's two and E06-S13's). */
export type ReviewDecisionAnswer =
  | "decisionIncomplete"
  | "noteInvalid"
  | "invalid"
  | "forbidden"
  | "notIndependent"
  | "notFound"
  | "concurrent"
  | "termsMismatch"
  | "notPending"
  | "archived"
  | "failed"
  | "handlingMismatch"
  | "handlingNoteInvalid"
  | "photoNotInRevision"
  | "busy"
  | "unknown";

/**
 * A decision's outcome: `decided`; `invalid` when the schema refuses the values and nothing is sent; `refused` with its
 * sentence; `reread` for a 403 `REVIEWER_NOT_INDEPENDENT`, every 409 and an outcome nobody knows (SV-523), after which
 * the page reads the review and the revision again in place; `silent` for a session answer, which shows nothing (E06S1-P8).
 */
export type ReviewDecisionOutcome =
  | { kind: "decided" }
  | { kind: "invalid"; fieldErrors: FieldErrors }
  | { kind: "refused"; answer: ReviewDecisionAnswer; reasonKeys: ListingKey[] }
  | { kind: "reread"; answer: ReviewDecisionAnswer; reasonKeys: ListingKey[] }
  | { kind: "silent" };

/** The form's state: the sentence of an answer, the reasons of a 403 `REVIEWER_NOT_INDEPENDENT`, or the fields' problems. */
export type DecisionFormState = FormState & { reasonKeys?: ListingKey[] };

/**
 * One decision's input; `markCount` is the open takedown marks the page's marks read answered (E06S9-D11, D14): absent
 * or 0 sends today's body, so a page that read none, or whose read is pending or failed, sends no handling reason.
 */
export type ReviewDecisionInput = { listingId: string; revisionNo: number; values: DecisionFormValues; dataVersion: number; markCount?: number };

export type ReviewDecisionFlowDeps = { decide: typeof decideListingRevision };

export const DECISION_ANSWER_KEYS: Record<ReviewDecisionAnswer, ListingKey> = {
  decisionIncomplete: "review.decision.answers.decisionIncomplete",
  noteInvalid: "review.decision.answers.noteInvalid",
  invalid: "review.decision.answers.invalid",
  forbidden: "review.decision.answers.forbidden",
  notIndependent: "review.decision.answers.notIndependent",
  notFound: "review.decision.answers.notFound",
  concurrent: "review.decision.answers.concurrent",
  termsMismatch: "review.decision.answers.termsMismatch",
  notPending: "review.decision.answers.notPending",
  archived: "review.decision.answers.archived",
  failed: "review.decision.answers.failed",
  handlingMismatch: HANDLING_MISMATCH_KEY,
  handlingNoteInvalid: "review.decision.answers.handlingNoteInvalid",
  photoNotInRevision: "review.decision.answers.photoNotInRevision",
  busy: "unsure.busy",
  unknown: "unsure.unknown",
};

/**
 * The 409 codes after which the page reads again. `TAKEDOWN_HANDLING_MISMATCH`, whichever its entry: the marks changed
 * since the page read them, so the page reads them again and the reviewer decides again with the values kept.
 */
const REREAD_409: Readonly<Record<string, ReviewDecisionAnswer>> = {
  CONCURRENT_MODIFICATION: "concurrent",
  REVISION_TERMS_MISMATCH: "termsMismatch",
  REVISION_NOT_PENDING: "notPending",
  LISTING_ARCHIVED: "archived",
  TAKEDOWN_HANDLING_MISMATCH: "handlingMismatch",
};

/** A 400's sentence by its entries (E06S4-D6): the cross-field rule first, then the note, else the body itself. */
function invalidAnswer(fields: readonly string[]): ReviewDecisionAnswer {
  if (fields.includes("decisionMatchesOutcome")) return "decisionIncomplete";
  if (fields.includes("note")) return "noteInvalid";
  return "invalid";
}

/** The answer of a refused decision, mapped by status and code, never by its text. */
function outcomeOfRefusal(result: Exclude<ApiResult<ListingRevisionChange>, { ok: true }>): ReviewDecisionOutcome {
  if (result.kind === "signed-out" || result.kind === "unavailable") return { kind: "silent" };
  const unsure = unsureOf(result);
  if (unsure?.kind === "busy") return { kind: "refused", answer: "busy", reasonKeys: [] };
  if (unsure !== null || result.kind === "network") return { kind: "reread", answer: "unknown", reasonKeys: [] };
  const fields = result.fieldErrors.map((entry) => entry.field);
  // The handling reason's own entry is shown under its field (E06S9-D14); the cross-field rule still comes first.
  if (result.status === 400 && fields.includes("handlingNote") && !fields.includes("decisionMatchesOutcome")) {
    return { kind: "invalid", fieldErrors: { handlingNote: "handlingNote" } };
  }
  if (result.status === 400) return { kind: "refused", answer: invalidAnswer(fields), reasonKeys: [] };
  if (result.status === 403 && result.code === "REVIEWER_NOT_INDEPENDENT") {
    const reasonKeys = fields.filter((field) => field.startsWith("reasons.")).map((field) => ineligibilityKey(field.slice("reasons.".length)));
    return { kind: "reread", answer: "notIndependent", reasonKeys };
  }
  if (result.status === 403) return { kind: "refused", answer: "forbidden", reasonKeys: [] };
  if (result.status === 404) return { kind: "refused", answer: "notFound", reasonKeys: [] };
  if (result.status === 409) {
    const code = result.code ?? "";
    const answer = Object.hasOwn(REREAD_409, code) ? (REREAD_409[code] as ReviewDecisionAnswer) : "failed";
    return { kind: "reread", answer, reasonKeys: [] };
  }
  // A named photo is not in the revision (listing-publish E06-S13): the values stay, and nothing is read again.
  if (result.status === 422 && result.code === "PHOTO_NOT_IN_REVISION") return { kind: "refused", answer: "photoNotInRevision", reasonKeys: [] };
  return { kind: "refused", answer: "failed", reasonKeys: [] };
}

/**
 * Sends one decision (listing-publish US-4 AC-3 to AC-5, E06S4-D5, D6): the values are checked with the form's schema
 * first and nothing is sent when it refuses them; else one POST with the chosen outcome's fields and the listing's data
 * version the page read. The server decides the decision, its shape, the reviewer's independence and the terms.
 */
export async function runReviewDecision(input: ReviewDecisionInput, deps: ReviewDecisionFlowDeps): Promise<ReviewDecisionOutcome> {
  const parsed = reviewDecisionSchema.safeParse(input.values);
  if (!parsed.success) return { kind: "invalid", fieldErrors: fieldErrorsOf(parsed.error) };
  const result = await deps.decide(input.listingId, input.revisionNo, requestBody(parsed.data, input.dataVersion, input.markCount));
  if (result.ok) return { kind: "decided" };
  return outcomeOfRefusal(result);
}

/** The form's state after an outcome: success, the fields' problems, or the answer's sentence with its reasons. */
export function decisionFormStateOf(outcome: ReviewDecisionOutcome): DecisionFormState {
  switch (outcome.kind) {
    case "decided":
      return successState();
    case "invalid":
      return invalidState(outcome.fieldErrors);
    case "silent":
      return initialFormState;
    case "refused":
    case "reread":
      return {
        status: "error",
        messageKey: DECISION_ANSWER_KEYS[outcome.answer],
        ...(outcome.reasonKeys.length > 0 ? { reasonKeys: outcome.reasonKeys } : {}),
      };
  }
}
