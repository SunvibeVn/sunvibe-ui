import type { ReactNode } from "react";

/** The message of a problem that has no control of its own; it takes the focus after a refused save (SV-193). */
export function ProblemText({ children }: { children: ReactNode }) {
  return (
    <p tabIndex={-1} data-problem className="text-sm text-rose-600">
      {children}
    </p>
  );
}
