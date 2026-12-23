import type { ListingRevisionDetail } from "../types";

import { formValues, sameValues } from "./revision-form";

// The rules of the quiet read of a Draft's problems (listing-publish E06-S13, spec section 6 "When the problems are read
// again", E06S13-D15, P15). The panel holds only when the read runs.

/** Whether the problems ask for ready photos: the one entry that can go away when the check of a photo ends. */
export function asksForReady(problems: ListingRevisionDetail["problems"]): boolean {
  return problems.some(({ part, rule }) => part === "PHOTO_FILE" && rule === "NOT_READY");
}

/**
 * The revision shown with the answer's problems and nothing else of it. Null when the answer is not that revision as it
 * is shown (another number, status, data version or stored value): what is shown stays, and the next read of the panel
 * brings the rest.
 */
export function withNewProblems(shown: ListingRevisionDetail, answer: ListingRevisionDetail): ListingRevisionDetail | null {
  const same =
    shown.revisionNo === answer.revisionNo &&
    shown.status === answer.status &&
    shown.dataVersion === answer.dataVersion &&
    sameValues(formValues(shown), formValues(answer));
  return same ? { ...shown, problems: answer.problems } : null;
}
