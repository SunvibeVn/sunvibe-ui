"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { NO_WITHDRAWALS, type WithdrawalsAnswer, withdrawalsAfter } from "../lib/landlord-withdrawal-model";
import { getLandlordWithdrawals } from "../services/landlord-api";

export type LandlordWithdrawalsState = WithdrawalsAnswer & {
  /** Reads again; what is on screen stays until the answer. */
  read(): Promise<void>;
};

/**
 * What this person may record about a landlord who withdraws. The page that shows it calls this once, so there is one read
 * and one version. `active` turns the question on; it is asked again whenever `of`, the block it belongs to, is a new one.
 */
export function useLandlordWithdrawals(leadId: string, active: boolean, of: unknown): LandlordWithdrawalsState {
  const [answer, setAnswer] = useState<WithdrawalsAnswer>(NO_WITHDRAWALS);
  /** Number of the newest read; an older answer is dropped. */
  const newest = useRef(0);

  const read = useCallback(async (): Promise<void> => {
    const mine = ++newest.current;
    const result = await getLandlordWithdrawals(leadId);
    if (mine === newest.current) setAnswer((before) => withdrawalsAfter(result, before));
  }, [leadId]);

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

  return { ...answer, read };
}
