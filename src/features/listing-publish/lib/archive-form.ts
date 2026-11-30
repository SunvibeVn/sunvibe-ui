import { normalizedNote } from "../schemas/freshness-record.schema";
import type { ListingArchiveRequest } from "../types";

/**
 * What the archive dialog holds (spec section 6, E06S9-D3): the chosen group (null until one is chosen) and the optional
 * note as typed. The dialog keeps them on a 409 `CONCURRENT_MODIFICATION`, so they can be sent again on the new version.
 */
export type ArchiveValues = { reasonGroup: string | null; note: string };

export const EMPTY_ARCHIVE: ArchiveValues = { reasonGroup: null, note: "" };

/** The note's counter, "n / 1,000": code points of the note as the server stores it (NFC, line ends as LF, trimmed). */
export function archiveNoteCount(note: string): number {
  const normalized = normalizedNote(note);
  return normalized === null ? 0 : [...normalized].length;
}

/**
 * The body of an archive: the data version the page read (listing BR-3), the checked group and the note as typed, or
 * null when it is blank (blank is none, E06S9-D3); the server normalizes it.
 */
export function archiveRequestBody(
  values: { reasonGroup: ListingArchiveRequest["reasonGroup"]; note: string },
  dataVersion: number,
): ListingArchiveRequest {
  return { dataVersion, reasonGroup: values.reasonGroup, note: normalizedNote(values.note) === null ? null : values.note };
}
