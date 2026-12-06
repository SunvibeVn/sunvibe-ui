import { z } from "zod";

import type { ListingStopsPause, ListingStopsTakedown } from "../types";

import { normalizedNote } from "./freshness-record.schema";

// The reason and the note of a pause or an urgent unpublish (listing-publish US-8 AC-1, AC-3, E06S8-D3, E06S8-P5), as
// the server's requests check them: a group of the command's closed list, and a required note of 1 to 1,000 code points
// once normalized (NFC, CR LF and CR as LF, trimmed of white space of every kind the server trims), at most 4,000 UTF-16
// units before that. The refusal of control and format characters stays the server's: its 400 reads as the note's
// problem. Each issue's message is the problem of its field, read as `stops.errors.<code>`.

/** The edge bound of the note in UTF-16 units, checked before it is normalized (`@Size`, ReviewNote.EDGE_UNITS). */
export const STOP_NOTE_EDGE_UNITS = 4000;
/** The note's bound in code points after normalization (ReviewNote.MAX_CODE_POINTS). */
export const STOP_NOTE_MAX_CODE_POINTS = 1000;

/** The closed lists of the generated client, in the contract's order: the dialog offers them as they are. */
export const PAUSE_REASON_GROUPS = ["OWNER_DEFERRAL", "CONTENT_EDIT", "OTHER"] as const satisfies readonly ListingStopsPause["reasonGroup"][];
export const TAKEDOWN_REASON_GROUPS = [
  "SUSPECTED_FRAUD",
  "COMPLAINT",
  "SERIOUS_DATA_ERROR",
  "OWNER_URGENT_REPORT",
] as const satisfies readonly ListingStopsTakedown["reasonGroup"][];

/** A code of the contract's list that a list above lacks makes this `false`, and the assignment below fails typecheck. */
type Covers<List extends readonly string[], Union extends string> = [Exclude<Union, List[number]>] extends [never] ? true : false;
const LISTS_COVER_THE_CONTRACT: [Covers<typeof PAUSE_REASON_GROUPS, ListingStopsPause["reasonGroup"]>, Covers<typeof TAKEDOWN_REASON_GROUPS, ListingStopsTakedown["reasonGroup"]>] = [
  true,
  true,
];
void LISTS_COVER_THE_CONTRACT;

/** The stop note's rule: required, then the edge bound, then the stored bound. */
export const stopNote = z.string().superRefine((value, context) => {
  if (value.length > STOP_NOTE_EDGE_UNITS) {
    context.addIssue({ code: "custom", message: "noteTooLong" });
    return;
  }
  const normalized = normalizedNote(value);
  if (normalized === null) {
    context.addIssue({ code: "custom", message: "noteRequired" });
    return;
  }
  if ([...normalized].length > STOP_NOTE_MAX_CODE_POINTS) context.addIssue({ code: "custom", message: "noteTooLong" });
});

export const pauseReasonSchema = z.object({
  reasonGroup: z.enum(PAUSE_REASON_GROUPS, { error: "reasonGroup" }),
  note: stopNote,
});

export const takedownReasonSchema = z.object({
  reasonGroup: z.enum(TAKEDOWN_REASON_GROUPS, { error: "reasonGroup" }),
  note: stopNote,
});

export type PauseReasonInput = z.output<typeof pauseReasonSchema>;
export type TakedownReasonInput = z.output<typeof takedownReasonSchema>;
