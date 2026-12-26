import type { ApiResult } from "@/features/auth/client";

/** The values of the messages `errors.busy`: how long the server asks to wait. */
export type BusyWait = { unit: "seconds" | "minutes" | "moment"; count: number };

const BUSY: Readonly<Record<string, number>> = { CHANGE_IN_PROGRESS: 503, MEDIA_SERVER_BUSY: 503, RATE_LIMITED: 429 };

function waitOf(seconds: number | undefined): BusyWait {
  if (seconds === undefined || seconds <= 0) return { unit: "moment", count: 0 };
  return seconds > 90 ? { unit: "minutes", count: Math.ceil(seconds / 60) } : { unit: "seconds", count: Math.ceil(seconds) };
}

/**
 * `busy` when the server did not take the call because it is busy or this person sent too much at once: this call stored
 * nothing, and the same one may go again after its `Retry-After` (SV-485). Nothing for any other answer.
 */
export function busyOf(result: ApiResult<unknown>): { busy?: BusyWait } {
  if (result.ok || result.kind !== "http" || result.code === undefined) return {};
  if (!Object.hasOwn(BUSY, result.code) || BUSY[result.code] !== result.status) return {};
  return { busy: waitOf(result.retryAfterSeconds) };
}
