import { z } from "zod";

import { normalizedNote } from "./freshness-record.schema";

// A reviewer's decision (listing-publish US-4 AC-3, E06S4-D6), as ListingRevisionDecisionRequest checks its fields
// (E06S4-P10): the closed lists, at most seven reasons, at most twenty named photos (listing-publish E06-S13), and the
// note's two bounds. The checks are not a closed list here: they are the codes of the review read's `checklist`, which
// the server owns (SV-413). It holds neither the cross-field rule `decisionMatchesOutcome` nor the refusal of control
// characters: the server answers both, and the form shows their sentences; that "Photo not accepted" needs a photo is
// the form's (`photosMissing`, E06S13-P21). Each issue's message is the problem of its field.

/** The edge bound of the note in UTF-16 units, checked before it is normalized (`@Size`, E06S4-A-2). */
export const DECISION_NOTE_EDGE_UNITS = 4000;
/** The note's bound in code points after normalization (NFC, CR LF and CR as LF, trimmed; E06S4-D6). */
export const DECISION_NOTE_MAX_CODE_POINTS = 1000;
/** At most seven reasons, as many as BR-7 has, checked first by the server (E06S4-D6, list bounds; E06S13-P23). */
export const DECISION_LIST_MAX = 7;
/**
 * The bound of the checks, far above the checklist's length: the server decides which checks an approval needs. It only
 * keeps a list of any length from being read (SV-240).
 */
export const DECISION_CHECKS_MAX = 20;
/** The photos a return may name: as many as a revision holds (listing BR-5; E06S13-P23). */
export const DECISION_PHOTOS_MAX = 20;

export const OUTCOMES = ["APPROVED", "NEEDS_CHANGES", "REJECTED"] as const;
/** In BR-7's order, which the form shows. */
export const CHANGE_REASONS = [
  "CONTENT_MISMATCH",
  "PHOTO_NOT_ACCEPTED",
  "PHOTO_OUTSIDE_CONSENT",
  "TEXT_RULE_VIOLATION",
  "MISSING_INFORMATION",
  "TERMS_MISMATCH",
  "OTHER",
] as const;
export const REJECTION_GROUPS = ["SUSPECTED_FRAUD", "WRONG_UNIT", "SERIOUS_VIOLATION", "OTHER"] as const;

const note = z.string().superRefine((value, context) => {
  if (value.length > DECISION_NOTE_EDGE_UNITS) {
    context.addIssue({ code: "custom", message: "noteTooLong" });
    return;
  }
  const normalized = normalizedNote(value);
  if (normalized !== null && [...normalized].length > DECISION_NOTE_MAX_CODE_POINTS) {
    context.addIssue({ code: "custom", message: "noteTooLong" });
  }
});

export const reviewDecisionSchema = z.object({
  outcome: z.enum(OUTCOMES, { error: "outcome" }),
  checks: z.array(z.string({ error: "checks" })).max(DECISION_CHECKS_MAX, { error: "checks" }),
  changeReasons: z.array(z.enum(CHANGE_REASONS, { error: "changeReasons" })).max(DECISION_LIST_MAX, { error: "changeReasons" }),
  rejectionGroup: z.enum(REJECTION_GROUPS, { error: "rejectionGroup" }).nullable(),
  note,
  // The handling reason of an approval with open takedown marks (listing-publish E06-S9, E06S9-D11, P5): optional, with
  // the note's bounds; its presence by outcome and marks is the form's and the server's (E06S9-D14).
  handlingNote: note.optional(),
  // The photos a return with "Photo not accepted" names (listing-publish E06-S13): optional, because only that return has
  // them. The flow sends what this schema returns, so they must be in it.
  notAcceptedPhotoIds: z
    .array(z.string({ error: "notAcceptedPhotoIds" }))
    .max(DECISION_PHOTOS_MAX, { error: "notAcceptedPhotoIds" })
    .optional(),
});

export type ReviewDecisionInput = z.output<typeof reviewDecisionSchema>;
