"use client";

import { useEffect, useEffectEvent } from "react";

/** Tells a page that its tab is on screen again: another tab, another app or the lock screen was there (SV-200). */
export function useTabReturn(onReturn: () => void): void {
  const returned = useEffectEvent(onReturn);
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") returned();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
}
