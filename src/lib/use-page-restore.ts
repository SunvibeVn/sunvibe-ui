"use client";

import { useEffect } from "react";

/**
 * Runs when the browser shows a page that it had kept whole for Back (bfcache): what stands there is as old as the visit, and
 * no effect runs again by itself. Not at the first showing of a page. `readAgain` must be stable.
 */
export function usePageRestore(readAgain: () => void): void {
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) readAgain();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [readAgain]);
}
