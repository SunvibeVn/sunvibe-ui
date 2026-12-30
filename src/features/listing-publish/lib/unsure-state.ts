import type { UnsureOutcome } from "@/features/lead-shared";

/** The outcome once the page has been read again (SV-523): one nobody knows no longer waits for "Reload". */
export function pageRead(outcome: UnsureOutcome | null): UnsureOutcome | null {
  return outcome?.kind === "unknown" ? { ...outcome, read: true } : outcome;
}
