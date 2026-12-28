import type { ApiResult } from "@/features/auth/client";

import { busyOf, type BusyWait } from "./busy-text";

/**
 * What a write ended with when its answer does not say what became of it (SV-523). `busy`: the server was busy; this
 * request stored nothing, and the same one may go again after the wait. `unknown`: no answer, a call that throws or any
 * other 5xx, so nobody can tell whether it was stored; `read` says whether the screen has read its data again since.
 */
export type UnsureOutcome = { kind: "busy"; wait: BusyWait } | { kind: "unknown"; read: boolean; correlationId?: string };

/** The outcome above that `result` stands for, or null for an answer that says what became of the write. */
export function unsureOf(result: ApiResult<unknown>): UnsureOutcome | null {
  const { busy } = busyOf(result);
  if (busy !== undefined) return { kind: "busy", wait: busy };
  if (result.ok) return null;
  if (result.kind === "network") return { kind: "unknown", read: false };
  if (result.kind !== "http" || result.status < 500) return null;
  const { correlationId } = result;
  return { kind: "unknown", read: false, ...(correlationId !== undefined && { correlationId }) };
}

/**
 * Sends one write and never throws: the two outcomes above are read here, for every write alike, and any other answer by
 * the caller; an answer the caller cannot read is unknown too, since the write was sent. A refused request, one the
 * session could not authorize included, is not unknown: it was not taken in.
 */
export async function runWrite<T, O>(
  send: () => Promise<ApiResult<T>>,
  outcomeOf: (result: ApiResult<T>) => O,
): Promise<O | UnsureOutcome> {
  try {
    const result = await send();
    return unsureOf(result) ?? outcomeOf(result);
  } catch {
    return { kind: "unknown", read: false };
  }
}

/**
 * After an unknown outcome the screen reads its data again before it offers to send again; `reread` answers whether it
 * could. Any other outcome is handed back as it is.
 */
export async function rereadAfter<O extends { kind: string }>(
  outcome: O | UnsureOutcome,
  reread: () => Promise<boolean>,
): Promise<O | UnsureOutcome> {
  if (!isUnknown(outcome)) return outcome;
  return { ...outcome, read: await reread().catch(() => false) };
}

function isUnknown(outcome: { kind: string }): outcome is Extract<UnsureOutcome, { kind: "unknown" }> {
  return outcome.kind === "unknown";
}
