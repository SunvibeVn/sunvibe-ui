"use client";

import { type RefObject, useCallback } from "react";

/**
 * Moves the focus to `target` when it is inside `home` or nowhere. An upload can run for minutes: a person who works
 * elsewhere on the page meanwhile keeps their place, and the answer waits on the screen.
 */
export function useOwnFocus(home: RefObject<HTMLElement | null>) {
  return useCallback(
    (target: HTMLElement | null | undefined) => {
      const at = document.activeElement;
      if (at === null || at === document.body || home.current?.contains(at)) target?.focus();
    },
    [home],
  );
}
