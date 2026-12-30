import type { PaperCheckContext } from "../types";

import { EMPTY_RECHECK, recheckAfterRead, type RecheckValues } from "./landlord-recheck-form";
import { EMPTY_OLD_CONFIRMATIONS, oldConfirmationsAfterRead, type OldConfirmationsValues } from "./old-confirmations-form";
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

export type CheckEntries = {
  acceptance: AcceptanceValues;
  refusal: RefusalValues;
  recheck: RecheckValues;
  oldConfirmations: OldConfirmationsValues;
  about: About | null;
};

export const NO_ENTRIES: CheckEntries = {
  acceptance: EMPTY_ACCEPTANCE,
  refusal: EMPTY_REFUSAL,
  recheck: EMPTY_RECHECK,
  oldConfirmations: EMPTY_OLD_CONFIRMATIONS,
  about: null,
};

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
 * What stays when the evidence was accepted or refused: the answer about old confirmations is stored on its own, before or
 * after that. The next read decides whether it is still about the evidence on screen.
 */
export const entriesAfterDecision = ({ oldConfirmations, about }: CheckEntries): CheckEntries => ({ ...NO_ENTRIES, oldConfirmations, about });

/**
 * The entries beside a new read. Beside other evidence nothing stays: the call and the notes are about the person whose
 * evidence was on screen. Beside the same evidence a note stays while a form can still send it, and a changed record takes the
 * ticks. When the acceptance is no longer possible its note is offered for the refusal the page then asks for, and that copy
 * goes again with the obstacle if nobody changed it.
 */
export function entriesAfterRead(entries: CheckEntries, context: PaperCheckContext): CheckEntries {
  const { proofId, landlordVersion } = context;
  const about: About = { proofId, landlordVersion, acceptable: canAccept(context), ...stopsOf(context) };
  const recheck = recheckAfterRead(entries.recheck, entries.about, context);
  const oldConfirmations = oldConfirmationsAfterRead(entries.oldConfirmations, entries.about, context);
  // Accepted meanwhile: neither form of the evidence is on screen, so nothing is kept in them.
  if (context.accepted === true) return { ...NO_ENTRIES, recheck, oldConfirmations, about };
  const before = entries.about;
  if (before === null) return { ...entries, about };
  if (before.proofId !== proofId) return { ...NO_ENTRIES, about };
  let { refusal } = entries;
  let acceptance = withoutOldAnswers(entries.acceptance, before, about);
  if (before.landlordVersion !== landlordVersion) acceptance = { ...acceptance, numbers: [], nameMatchesPaper: false };
  if (before.acceptable && !about.acceptable && refusal.basis === "") refusal = { ...refusal, basis: acceptance.basis };
  else if (!before.acceptable && about.acceptable && refusal.basis === acceptance.basis) refusal = { ...refusal, basis: "" };
  return { acceptance, refusal, recheck, oldConfirmations, about };
}
