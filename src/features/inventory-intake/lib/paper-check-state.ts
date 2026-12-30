import type { PaperCheckContext } from "../types";

import { EMPTY_RECHECK, recheckAfterRead, type RecheckValues } from "./landlord-recheck-form";
import { type AcceptanceValues, EMPTY_ACCEPTANCE, EMPTY_REFUSAL, type RefusalValues, stoppedCodes } from "./paper-check-form";
import { canAccept } from "./paper-check-model";

// What a checker has typed (property-create paper owner PU-8, P7-D10). It outlives its forms, because an obstacle that a
// new read shows takes the form of the acceptance away. In memory alone, and gone with the page.

/** Which evidence, which state of the landlord's record and which stops the entries were made about. */
type About = Pick<PaperCheckContext, "proofId" | "landlordVersion"> & {
  acceptable: boolean;
  /** The stopped homes that were asked about; absent when none was. */
  stoppedHomes?: string;
  /** The time before which no call counts; absent when nothing ever stopped. */
  stoppedAt?: string;
};

export type CheckEntries = { acceptance: AcceptanceValues; refusal: RefusalValues; recheck: RecheckValues; about: About | null };

export const NO_ENTRIES: CheckEntries = { acceptance: EMPTY_ACCEPTANCE, refusal: EMPTY_REFUSAL, recheck: EMPTY_RECHECK, about: null };

function stopsOf(context: PaperCheckContext): Pick<About, "stoppedHomes" | "stoppedAt"> {
  const homes = context.returnAfterWithdrawal?.ownHome === true ? "own" : [...stoppedCodes(context)].sort().join(" ");
  return {
    ...(homes === "" ? {} : { stoppedHomes: homes }),
    ...(context.earliestContactAfter ? { stoppedAt: context.earliestContactAfter } : {}),
  };
}

/** Other stopped homes take both answers about them; a newer stop alone takes what the landlord wanted before it. */
function withoutOldAnswers(acceptance: AcceptanceValues, before: About, about: About): AcceptanceValues {
  const otherHomes = before.stoppedHomes !== about.stoppedHomes;
  if (!otherHomes && before.stoppedAt === about.stoppedAt) return acceptance;
  return { ...acceptance, stillWanted: undefined, stoppedCode: otherHomes ? undefined : acceptance.stoppedCode };
}

/**
 * The entries beside a new read. A note stays while a form can still send it. Beside other evidence the rest goes, because the call was about the
 * old one; beside a changed record the ticks go. When the acceptance is no longer possible its note is offered for the
 * refusal the page then asks for, and that copy goes again with the obstacle or the evidence if nobody changed it.
 */
export function entriesAfterRead(entries: CheckEntries, context: PaperCheckContext): CheckEntries {
  const { proofId, landlordVersion } = context;
  const about: About = { proofId, landlordVersion, acceptable: canAccept(context), ...stopsOf(context) };
  const recheck = recheckAfterRead(entries.recheck, entries.about, context);
  // Accepted meanwhile: neither form of the evidence is on screen, so nothing is kept in them.
  if (context.accepted === true) return { ...NO_ENTRIES, recheck, about };
  const before = entries.about;
  if (before === null) return { ...entries, about };
  const sameEvidence = before.proofId === proofId;
  let { acceptance, refusal } = entries;
  if (!sameEvidence) {
    acceptance = { ...EMPTY_ACCEPTANCE, basis: acceptance.basis };
    refusal = { ...EMPTY_REFUSAL, basis: refusal.basis };
  } else {
    acceptance = withoutOldAnswers(acceptance, before, about);
    if (before.landlordVersion !== landlordVersion) acceptance = { ...acceptance, numbers: [], nameMatchesPaper: false };
  }
  if (sameEvidence && before.acceptable && !about.acceptable && refusal.basis === "") refusal = { ...refusal, basis: acceptance.basis };
  else if (!before.acceptable && (about.acceptable || !sameEvidence) && refusal.basis === acceptance.basis) refusal = { ...refusal, basis: "" };
  return { acceptance, refusal, recheck, about };
}
