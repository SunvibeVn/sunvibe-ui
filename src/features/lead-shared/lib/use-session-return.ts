"use client";

import { useEffect, useEffectEvent, useRef } from "react";

import { useSession } from "@/features/auth/client";

/**
 * Tells a page that stayed on screen through an outage of the session (`SessionOutageNotice`, SV-191) that the session
 * is back: once per outage, never for the sign-in the page was opened with.
 */
export function useSessionReturn(onReturn: () => void): void {
  const { status } = useSession();
  const away = useRef(false);
  const returned = useEffectEvent(onReturn);
  useEffect(() => {
    if (status === "unavailable") away.current = true;
    else if (status === "signed-in" && away.current) {
      away.current = false;
      returned();
    }
  }, [status]);
}
