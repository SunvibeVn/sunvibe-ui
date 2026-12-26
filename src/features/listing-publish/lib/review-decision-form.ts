import { normalizedNote } from "../schemas/freshness-record.schema";
import type { ListingRevisionDecisionRequest } from "../types";

type Outcome = ListingRevisionDecisionRequest["outcome"];
type Body = ListingRevisionDecisionRequest;

/**
 * What a reviewer chose and typed (spec section 6, E06S4-D6). The page holds these values, so a re-read in place keeps
 * them exactly while the reader may still decide, but for the ticks of the checks once something they are about changed;
 * each outcome's own fields stay while another outcome is chosen, and only the chosen outcome's fields are sent.
 */
export type DecisionFormValues = {
  outcome: Outcome | null;
  checks: string[];
  changeReasons: string[];
  rejectionGroup: string | null;
  note: string;
  /**
   * The handling reason of an approval whose unit and mode hold open takedown marks (listing-publish US-4 AC-7, E06S9-D11,
   * D14): optional, so the values of a listing without a mark stay as they are; absent reads as "".
   */
  handlingNote?: string;
  /** The photos a return with "Photo not accepted" names, by id (listing-publish E06-S13, E06S13-P21); absent reads as none. */
  notAcceptedPhotoIds?: string[];
};

/** The one reason that names photos: "Photo not accepted." (listing-publish E06-S13, BR-7). */
export const PHOTO_NOT_ACCEPTED = "PHOTO_NOT_ACCEPTED" satisfies NonNullable<Body["changeReasons"]>[number];

export const EMPTY_DECISION_FORM: DecisionFormValues = { outcome: null, checks: [], changeReasons: [], rejectionGroup: null, note: "" };

/**
 * Approve is sent only with every item of the checklist ticked and terms that equal a version of the agreement
 * (spec section 6): a revision whose terms equal no version cannot be approved (E06S4-D7). The server decides again.
 */
export function mayApprove(values: DecisionFormValues, checklist: readonly string[], termsMatch: string): boolean {
  return checklist.length > 0 && checklist.every((code) => values.checks.includes(code)) && termsMatch !== "NONE";
}

/**
 * Approve waits for the handling reason when the unit and mode hold open marks (E06S9-D11): the reason is missing for an
 * approval with marks whose reason is blank once normalized. A UX gate only: the server decides again.
 */
export function handlingNoteMissing(values: DecisionFormValues, markCount: number): boolean {
  return markCount > 0 && values.outcome === "APPROVED" && normalizedNote(values.handlingNote ?? "") === null;
}

/**
 * The reviewer's choices as far as the page still shows them (SV-413; listing-publish E06-S13, E06S13-P21): a read again in
 * place may list fewer checks or photos than were ticked. The ticks are those of the present `checklist`, the photos
 * those of the present list (`photoIds`) in its order, and "Photo not accepted" stays only while that list has one.
 */
export function shownDecision(values: DecisionFormValues, checklist: readonly string[], photoIds: readonly string[]): DecisionFormValues {
  const { notAcceptedPhotoIds: chosen } = values;
  const shown: DecisionFormValues = {
    ...values,
    checks: checklist.filter((code) => values.checks.includes(code)),
    changeReasons: values.changeReasons.filter((code) => code !== PHOTO_NOT_ACCEPTED || photoIds.length > 0),
  };
  return chosen === undefined ? shown : { ...shown, notAcceptedPhotoIds: photoIds.filter((photoId) => chosen.includes(photoId)) };
}

/** A return with "Photo not accepted" waits until it names a photo (E06S13-P21). A UX gate only: the server decides again. */
export function photosMissing(values: DecisionFormValues): boolean {
  return values.outcome === "NEEDS_CHANGES" && values.changeReasons.includes(PHOTO_NOT_ACCEPTED) && (values.notAcceptedPhotoIds ?? []).length === 0;
}

/** The note's counter: code points of the note as the server stores it (NFC, CR LF and CR as LF, trimmed). */
export function noteCount(note: string): number {
  const normalized = normalizedNote(note);
  return normalized === null ? 0 : [...normalized].length;
}

/**
 * The body of a decision (E06S4-P10): the data version the page read, the outcome and only its own fields: the checks
 * for Approve, the reasons and the note for a return, the group and the note for a rejection. What the reviewer left
 * out is sent as it is, and the server answers `decisionMatchesOutcome`. An approval of a listing with `markCount` open
 * takedown marks also sends the handling reason as typed (E06S9-D11); without a mark the body is exactly today's, with
 * no `handlingNote` key (E06S9-D14, D18), and a return or a rejection never carries it. A return with "Photo not
 * accepted" names its photos; no other body has them, whatever was chosen before (listing-publish E06-S13).
 */
export function requestBody(values: DecisionFormValues & { outcome: Outcome }, dataVersion: number, markCount = 0): Body {
  switch (values.outcome) {
    case "APPROVED": {
      const checks = values.checks as NonNullable<Body["checks"]>;
      if (markCount > 0) return { dataVersion, outcome: "APPROVED", checks, handlingNote: values.handlingNote ?? "" };
      return { dataVersion, outcome: "APPROVED", checks };
    }
    case "NEEDS_CHANGES": {
      const changeReasons = values.changeReasons as NonNullable<Body["changeReasons"]>;
      const body: Body = { dataVersion, outcome: "NEEDS_CHANGES", changeReasons, note: values.note };
      return changeReasons.includes(PHOTO_NOT_ACCEPTED) ? { ...body, notAcceptedPhotoIds: values.notAcceptedPhotoIds ?? [] } : body;
    }
    case "REJECTED":
      return { dataVersion, outcome: "REJECTED", rejectionGroup: values.rejectionGroup as Body["rejectionGroup"], note: values.note };
  }
}
