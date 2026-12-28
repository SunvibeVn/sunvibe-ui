"use client";

import { type FocusEvent, type RefObject, useEffect, useRef } from "react";

/**
 * A button that leaves the page once its work is done hands its focus to `target`; without this the focus would fall
 * back to the start of the page. Put the returned handlers on the button. Nothing moves when the focus was elsewhere.
 * `options` goes to that `focus()`; keep it one constant.
 */
export function useFocusHandover(present: boolean, target: RefObject<HTMLElement | null>, options?: FocusOptions) {
  const focused = useRef(false);
  useEffect(() => {
    if (present || !focused.current) return;
    focused.current = false;
    target.current?.focus(options);
  }, [present, target, options]);
  return {
    onFocus: () => {
      focused.current = true;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      // Another window took the focus: the button still holds it here.
      focused.current = document.activeElement === event.currentTarget;
    },
  };
}
