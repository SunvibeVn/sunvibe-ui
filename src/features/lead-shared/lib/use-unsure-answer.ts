"use client";

import { useState } from "react";

import type { UnsureOutcome } from "./write-flow";

/**
 * An unsure outcome as its form shows it. `held`: its submit waits for a read, and closing the form leaves the page unread.
 * `reload`: "Reload" for a read that failed, with whether one runs and how many failed.
 */
export type UnsureAnswer = { outcome: UnsureOutcome | null; held: boolean; reload: () => void; reloading: boolean; failures: number };

/**
 * The unsure part of a form's last outcome (SV-523). After an outcome nobody knows the form may not send again until the
 * page has been read: the action asked for that read already; when it failed, "Reload" asks once more.
 */
export function useUnsureAnswer(last: { kind: string } | UnsureOutcome | null, onUnknown: () => Promise<boolean>): UnsureAnswer {
  const [readFor, setReadFor] = useState<UnsureOutcome | null>(null);
  const [reloading, setReloading] = useState(false);
  const [failures, setFailures] = useState(0);

  if (last === null || !isUnsure(last)) return { outcome: null, held: false, reload: () => undefined, reloading: false, failures: 0 };
  const outcome = last === readFor && last.kind === "unknown" ? { ...last, read: true } : last;
  const unread = outcome.kind === "unknown" && !outcome.read;
  return {
    outcome,
    held: unread || reloading,
    reloading,
    failures,
    reload: () => {
      if (reloading) return;
      // No transition: a page whose read an effect makes would hold that read back until the transition, waiting for it, ends.
      setReloading(true);
      void onUnknown()
        .catch(() => false)
        .then((read) => {
          setReloading(false);
          if (read) setReadFor(last);
          else setFailures((count) => count + 1);
        });
    },
  };
}

const isUnsure = (outcome: { kind: string }): outcome is UnsureOutcome => outcome.kind === "busy" || outcome.kind === "unknown";
