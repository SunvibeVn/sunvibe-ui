import type { AccountConfirmationAnswer, PaperCheckContext } from "../types";

import { OLD_CONFIRMATIONS_VERSION, type OldConfirmationsAnswer, offeredAnswers } from "./old-confirmations-form";

// What a checker reads of the accounts that once confirmed the lead (property-create paper owner PL-49, 7.2). No account is
// named and none is counted, here or by the server.

export type AccountConfirmationsView = {
  /** An account still has a say on this lead. */
  canStop: boolean;
  /** A yes would end that, and none can be stored with the evidence shown. */
  noYes: boolean;
  /** An answer of the landlord still holds. */
  holds: boolean;
  managerChecked: boolean;
  /** The time after which the call for a yes has to lie; null without one, or where no yes can be stored. */
  callAfter: string | null;
  /** When an account last tried in vain, and whether that was after the last call of the landlord. */
  lastTry: { at: string; afterTheCall: boolean } | null;
  offered: readonly OldConfirmationsAnswer[];
  /** The server asks other questions than this page shows, so no answer can be sent. */
  questionsChanged: boolean;
  answers: readonly AccountConfirmationAnswer[];
  total: number;
};

/** The newest call or meeting that a yes or a no rests on. A doubt is no call, so it does not end the need for a new one. */
function lastCall(answers: readonly AccountConfirmationAnswer[]): number {
  return Math.max(...answers.map(({ answer, contactedAt }) => (answer !== "IN_DOUBT" && contactedAt ? Date.parse(contactedAt) : -Infinity)));
}

/**
 * Null where there is nothing to say, which is most leads: no account ever confirmed, this person may not read it, or the
 * server does not know the question yet.
 */
export function accountConfirmationsView(context: PaperCheckContext): AccountConfirmationsView | null {
  const { accountConfirmations, recheckOnly } = context;
  if (!accountConfirmations || recheckOnly === true) return null;
  const { questionVersion, callAfter, lastTriedInVain, answers = [] } = accountConfirmations;
  const canStop = accountConfirmations.canStop === true;
  if (!canStop && answers.length === 0) return null;
  const holds = answers.some((answer) => answer.holds === true);
  const offered = offeredAnswers(context);
  return {
    canStop,
    noYes: canStop && accountConfirmations.endable !== true,
    holds,
    // Not told counts as the narrower fact, as in the form.
    managerChecked: accountConfirmations.managerChecked !== false,
    callAfter: offered.includes("AGREED") ? (callAfter ?? null) : null,
    lastTry: lastTriedInVain ? { at: lastTriedInVain, afterTheCall: Date.parse(lastTriedInVain) > lastCall(answers) } : null,
    offered,
    questionsChanged: (canStop || holds) && questionVersion !== OLD_CONFIRMATIONS_VERSION,
    answers,
    total: accountConfirmations.total ?? answers.length,
  };
}
