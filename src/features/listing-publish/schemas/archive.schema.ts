import { z } from "zod";

import type { ListingArchiveRequest } from "../types";

import { normalizedNote } from "./freshness-record.schema";

// The group and the note of a person's archive (listing-publish US-9 AC-2, E06S9-D3, E06S9-P5), as the server's
// ListingArchiveRequest checks them: one of the four groups a person gives (never the system's AGREEMENT_ENDED), and an
// optional note under ReviewNote's rule: blank is none; else at most 4,000 UTF-16 units before it is normalized, then at
// most 1,000 code points once normalized (NFC, CR LF and CR as LF, trimmed), with no control or format character but
// the line feed. Each issue's message is the problem of its field, read as `archive.errors.<code>`.

/** The edge bound of the note in UTF-16 units, checked before it is normalized (`@Size`, ReviewNote.EDGE_UNITS). */
export const ARCHIVE_NOTE_EDGE_UNITS = 4000;
/** The note's bound in code points after normalization (ReviewNote.MAX_CODE_POINTS). */
export const ARCHIVE_NOTE_MAX_CODE_POINTS = 1000;

/** The four groups of the request, in the contract's order: the dialog offers them as they are. */
export const ARCHIVE_REASON_GROUPS = [
  "UNIT_LET",
  "CREATED_IN_ERROR",
  "ADVERTISING_ENDED",
  "OTHER",
] as const satisfies readonly ListingArchiveRequest["reasonGroup"][];

/** A code of the contract's list that the list above lacks makes this `false`, and the assignment fails typecheck. */
type Covers<List extends readonly string[], Union extends string> = [Exclude<Union, List[number]>] extends [never] ? true : false;
const LIST_COVERS_THE_CONTRACT: Covers<typeof ARCHIVE_REASON_GROUPS, ListingArchiveRequest["reasonGroup"]> = true;
void LIST_COVERS_THE_CONTRACT;

/** Categories Cc and Cf, as ReviewNote.storable refuses them; the line feed is the one control character it keeps. */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;

/** The archive note's rule: optional, then the edge bound, then the stored bound and the stored characters. */
export const archiveNote = z.string().superRefine((value, context) => {
  if (value.length > ARCHIVE_NOTE_EDGE_UNITS) {
    context.addIssue({ code: "custom", message: "noteTooLong" });
    return;
  }
  const normalized = normalizedNote(value);
  if (normalized === null) return;
  const points = [...normalized];
  if (points.length > ARCHIVE_NOTE_MAX_CODE_POINTS) {
    context.addIssue({ code: "custom", message: "noteTooLong" });
    return;
  }
  if (points.some((point) => point !== "\n" && CONTROL_OR_FORMAT.test(point))) context.addIssue({ code: "custom", message: "note" });
});

export const archiveSchema = z.object({
  reasonGroup: z.enum(ARCHIVE_REASON_GROUPS, { error: "reasonGroup" }),
  note: archiveNote,
});

export type ArchiveInput = z.output<typeof archiveSchema>;
