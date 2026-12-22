"use client";

import { type ReactNode, useEffect, useRef } from "react";

type FieldProblemProps = {
  id?: string;
  /** The answer of the submit that was refused: each new one takes the focus again, also for the same reason (SV-161). */
  refusal: object;
  children: ReactNode;
};

/** What is wrong with a part of a step that has no field of its own to focus. It takes focus, so it is seen and read out. */
export function FieldProblem({ id, refusal, children }: FieldProblemProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [refusal === null]);
  return (
    <p ref={ref} id={id} tabIndex={-1} role="alert" className="text-sm text-rose-600 focus:outline-none">
      {children}
    </p>
  );
}
