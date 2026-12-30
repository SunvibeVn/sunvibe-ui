import { usePageHide } from "@/lib/use-page-hide";
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { isNotFound, NO_WITHDRAWALS, type WithdrawalsAnswer, withdrawalsAfter, type WithdrawalSaid } from "../lib/landlord-withdrawal-model";
import { getLandlordWithdrawals } from "../services/landlord-api";

export type LandlordWithdrawalsState = WithdrawalsAnswer & {
  /** Reads again; what is on screen stays until the answer. True when the server knows no such lead for this person. */
  read(): Promise<boolean>;
  /** What became of the last press. It outlives the offer: a lead that went to somebody else still answers the press. */
  said: WithdrawalSaid | null;
  say(said: WithdrawalSaid | null): void;
  /** How often the page was left: a command that answers after that shows and reads nothing. */
  visit(): number;
};

/**
 * What this person may record about a landlord who withdraws. The page that shows it calls this once, so there is one read
 * and one version. `active` turns the question on; it is asked again whenever `of`, the block it belongs to, is a new one.
 */
export function useLandlordWithdrawals(leadId: string, active: boolean, of: unknown): LandlordWithdrawalsState {
  const [answer, setAnswer] = useState<WithdrawalsAnswer>(NO_WITHDRAWALS);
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
    const result = await getLandlordWithdrawals(leadId);
    if (mine === newest.current) setAnswer((before) => withdrawalsAfter(result, before));
    return isNotFound(result);
  }, [leadId]);
  // Another lead, or a route that Next keeps hidden (Activity) after navigating away: nobody finds what was said there.
  useLayoutEffect(() => forget, [forget, read]);

  useEffect(() => {
    if (active) void read();
  }, [active, read, of]);

  // Another lead, a block that is gone, or a route that Next keeps hidden (Activity): nothing of the last answer stays.
  useLayoutEffect(
    () => () => {
      newest.current += 1;
      setAnswer(NO_WITHDRAWALS);
    },
    [active, read],
  );

  return { ...answer, read, said, say, visit };
}
