import type { ReinstatementBody } from "../services/stop-api";

/** What the reinstatement dialog holds (spec section 6): the note as typed, kept on a 409 `CONCURRENT_MODIFICATION`. */
export type ReinstatementValues = { note: string };

export const EMPTY_REINSTATEMENT: ReinstatementValues = { note: "" };

/** The body of a reinstatement: the data version the controls read answered and the note as typed. */
export function reinstatementRequestBody(values: ReinstatementValues, dataVersion: number): ReinstatementBody {
  return { dataVersion, note: values.note };
}
