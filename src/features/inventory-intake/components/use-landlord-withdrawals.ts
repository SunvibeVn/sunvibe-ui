"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { usePageHide } from "@/lib/use-page-hide";

import { isNotFound, NO_WITHDRAWALS, type WithdrawalsAnswer, withdrawalsAfter, type WithdrawalSaid } from "../lib/landlord-withdrawal-model";
import { getLandlordWithdrawals } from "../services/landlord-api";

export type LandlordWithdrawalsState = WithdrawalsAnswer & {
  /** The lead speaks for a landlord of now whom this person may stop. A read about chosen evidence changes nothing of it. */
  namesLandlord: boolean;
  /** Reads again; what is on screen stays until the answer. True when the server knows no such lead for this person. */
  read(): Promise<boolean>;
  /** What became of the last press. It outlives the offer: a lead that went to somebody else still answers the press. */
  said: WithdrawalSaid | null;
  say(said: WithdrawalSaid | null): void;
  /** How often the page was left: a command that answers after that shows and reads nothing. */
  visit(): number;
};

type Held = { answer: WithdrawalsAnswer; proofId?: string; namesLandlord: boolean };

const NOTHING_HELD: Held = { answer: NO_WITHDRAWALS, namesLandlord: false };

/**
 * What this person may record about a landlord who withdraws. The page that shows it calls this once, so there is one read
 * and one version. `active` turns the question on; it is asked again whenever `of`, the block it belongs to, is a new one.
 * `proofId` names evidence of another landlord of the lead, whom "everything" then means (PL-46).
 */
export function useLandlordWithdrawals(leadId: string, active: boolean, of: unknown, proofId?: string): LandlordWithdrawalsState {
  const [held, setHeld] = useState<Held>(NOTHING_HELD);
  /** Number of the newest read; an older answer is dropped. */
  const newest = useRef(0);
  const [said, say] = useState<WithdrawalSaid | null>(null);
  const left = useRef(0);
  const visit = useCallback(() => left.current, []);

  const forget = useCallback(() => {
    left.current += 1;
    say(null);
  }, []);
  usePageHide(forget);

  const read = useCallback(async (): Promise<boolean> => {
    const mine = ++newest.current;
    const result = await getLandlordWithdrawals(leadId, undefined, proofId);
    if (mine === newest.current) {
      setHeld((before) => {
        const answer = withdrawalsAfter(result, before.proofId === proofId ? before.answer : NO_WITHDRAWALS);
        // A read about chosen evidence, or one that failed, tells nothing new of the landlord of now.
        const namesLandlord = proofId !== undefined || answer.failed !== null ? before.namesLandlord : Boolean(answer.offer?.everything);
        return { answer, proofId, namesLandlord };
      });
    }
    // Asked about chosen evidence, "not found" can speak of that evidence alone.
    return proofId === undefined && isNotFound(result);
  }, [leadId, proofId]);
  // Another lead, or a route that Next keeps hidden (Activity) after navigating away: nobody finds what was said there.
  useLayoutEffect(() => forget, [forget, read]);

  useEffect(() => {
    if (active) void read();
  }, [active, read, of]);

  // Another lead, a block that is gone, or a route that Next keeps hidden (Activity): nothing of the last answer stays.
  useLayoutEffect(
    () => () => {
      newest.current += 1;
      setHeld(NOTHING_HELD);
    },
    [active, leadId],
  );

  // Never the homes of one landlord while the page speaks of another.
  const answer = held.proofId === proofId ? held.answer : NO_WITHDRAWALS;
  return { ...answer, namesLandlord: held.namesLandlord, read, said, say, visit };
}
