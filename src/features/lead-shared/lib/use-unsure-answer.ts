"use client";

import { useState, useTransition } from "react";

import type { UnsureOutcome } from "./write-flow";

/** An unsure outcome as its form shows it, whether its submit waits for a read, and "Reload" for a read that failed. */
export type UnsureAnswer = { outcome: UnsureOutcome | null; held: boolean; reload: () => void };

/**
 * The unsure part of a form's last outcome (SV-523). After an outcome nobody knows the form may not send again until the
 * page has been read: the action asked for that read already; when it failed, "Reload" asks once more.
 */
export function useUnsureAnswer(last: { kind: string } | UnsureOutcome | null, onUnknown: () => Promise<boolean>): UnsureAnswer {
  const [readFor, setReadFor] = useState<UnsureOutcome | null>(null);
  const [reloading, startReload] = useTransition();

  if (last === null || !isUnsure(last)) return { outcome: null, held: false, reload: () => undefined };
  const outcome = last === readFor && last.kind === "unknown" ? { ...last, read: true } : last;
  const unread = outcome.kind === "unknown" && !outcome.read;
  return {
    outcome,
    held: unread || reloading,
    reload: () => {
      if (reloading) return;
      startReload(async () => {
        if (await onUnknown().catch(() => false)) setReadFor(last);
      });
    },
  };
}

const isUnsure = (outcome: { kind: string }): outcome is UnsureOutcome => outcome.kind === "busy" || outcome.kind === "unknown";
