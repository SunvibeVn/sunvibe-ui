import { normalizedNote } from "../schemas/freshness-record.schema";

/**
 * What the pause or urgent unpublish dialog holds (spec section 6): the chosen group ("" until one is chosen) and the
 * note as typed. The dialog keeps them on a 409 `CONCURRENT_MODIFICATION`, so they can be sent again on the new version.
 */
export type StopReasonValues = { reasonGroup: string; note: string };

export const EMPTY_STOP_REASON: StopReasonValues = { reasonGroup: "", note: "" };

/** The note's counter, "n / 1,000": code points of the note as the server stores it (NFC, line ends as LF, trimmed). */
export function noteCount(note: string): number {
  const normalized = normalizedNote(note);
  return normalized === null ? 0 : [...normalized].length;
}

/**
 * The body of a pause or an urgent unpublish: the data version the controls read answered (listing BR-3), the checked
 * group and the note as typed; the server normalizes it.
 */
export function stopRequestBody<Group extends string>(
  values: { reasonGroup: Group; note: string },
  dataVersion: number,
): { dataVersion: number; reasonGroup: Group; note: string } {
  return { dataVersion, reasonGroup: values.reasonGroup, note: values.note };
}
