import type { PaperCheckContext } from "../types";

import { type AcceptanceValues, EMPTY_ACCEPTANCE, EMPTY_REFUSAL, type RefusalValues } from "./paper-check-form";
import { canAccept } from "./paper-check-model";

// What a checker has typed (property-create paper owner PU-8, P7-D10). It outlives its forms, because an obstacle that a
// new read shows takes the form of the acceptance away. In memory alone, and gone with the page.

/** Which evidence and which state of the landlord's record the entries were made about. */
type About = Pick<PaperCheckContext, "proofId" | "landlordVersion"> & { acceptable: boolean };

export type CheckEntries = { acceptance: AcceptanceValues; refusal: RefusalValues; about: About | null };

export const NO_ENTRIES: CheckEntries = { acceptance: EMPTY_ACCEPTANCE, refusal: EMPTY_REFUSAL, about: null };

/**
 * The entries beside a new read. A note stays while a form can still send it. Beside other evidence the rest goes, because the call was about the
 * old one; beside a changed record the ticks go. When the acceptance is no longer possible its note is offered for the
 * refusal the page then asks for, and that copy goes again with the obstacle or the evidence if nobody changed it.
 */
export function entriesAfterRead(entries: CheckEntries, context: PaperCheckContext): CheckEntries {
  const { proofId, landlordVersion } = context;
  const about: About = { proofId, landlordVersion, acceptable: canAccept(context) };
  // Accepted meanwhile: neither form is on screen, so nothing is kept in them.
  if (context.accepted === true) return { ...NO_ENTRIES, about };
  const before = entries.about;
  if (before === null) return { ...entries, about };
  const sameEvidence = before.proofId === proofId;
  let { acceptance, refusal } = entries;
  if (!sameEvidence) {
    acceptance = { ...EMPTY_ACCEPTANCE, basis: acceptance.basis };
    refusal = { ...EMPTY_REFUSAL, basis: refusal.basis };
  } else if (before.landlordVersion !== landlordVersion) {
    acceptance = { ...acceptance, numbers: [], nameMatchesPaper: false };
  }
  if (sameEvidence && before.acceptable && !about.acceptable && refusal.basis === "") refusal = { ...refusal, basis: acceptance.basis };
  else if (!before.acceptable && (about.acceptable || !sameEvidence) && refusal.basis === acceptance.basis) refusal = { ...refusal, basis: "" };
  return { acceptance, refusal, about };
}
