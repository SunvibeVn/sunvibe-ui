"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

/** What a save asks the user to correct: a marked control, or a text that marks itself (`ProblemText`, a box title). */
const PROBLEM = '[aria-invalid="true"], [data-problem]';

/**
 * After a save that was not accepted: the focus goes to the first thing to correct inside `ref`, brought to the middle
 * of the screen, between the bars at its top and bottom (SV-193). `busy`: the controls are disabled and take no focus
 * yet. The focus stays where it is when the user went on to a control outside `ref` meanwhile, or when nothing is
 * marked. A user who only scrolled away is brought back: what was just saved needs them.
 */
export function useProblemFocus(ref: RefObject<HTMLElement | null>, busy = false): () => void {
  const [asked, setAsked] = useState(0);
  const answered = useRef(0);
  useEffect(() => {
    if (asked === answered.current || busy) return;
    answered.current = asked;
    const active = document.activeElement;
    if (active !== null && active !== document.body && !ref.current?.contains(active)) return;
    const problem = ref.current?.querySelector<HTMLElement>(PROBLEM);
    problem?.focus({ preventScroll: true });
    problem?.scrollIntoView({ block: "center" });
  }, [asked, busy, ref]);
  return useCallback(() => setAsked((count) => count + 1), []);
}
