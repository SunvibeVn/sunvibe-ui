"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * The ref of a form: after each of its answers, also the same one again, the first field in error takes the focus. A radio
 * takes no `aria-invalid`, so it is marked with `data-invalid`.
 */
export function useErrorFocus(state: object): RefObject<HTMLFormElement | null> {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled), [data-invalid="true"]:not(:disabled)')?.focus();
  }, [state]);
  return ref;
}
