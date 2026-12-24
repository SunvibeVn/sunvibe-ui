import type { ApiResult } from "@/features/auth/client";

// When a group is saved by itself, and when a save without an answer is sent again (survey-checklist AS-D1, AS-D7).
// Every time is a number of milliseconds from one clock that the caller reads; nothing here looks at the time itself.

export const AUTOSAVE = {
  /** A pause in the typing this long, and the group is due. */
  quietMs: 5_000,
  /** Between the starts of two automatic saves of a group; also the longest a change waits while the typing goes on. */
  spacingMs: 20_000,
  retryMs: [5_000, 15_000, 45_000],
  repeatMs: 60_000,
  /** After a try, a signal (the network is back, the page is in sight again) waits for the end of this. */
  signalGapMs: 5_000,
  /** This many answers of 5xx in a row to the same body, and it is not sent again. */
  serverErrors: 3,
} as const;

/** The first and last change that wait for a save, and when the last automatic save of the group left. */
export type GroupTiming = { firstChangeAt: number | null; lastChangeAt: number | null; startedAt: number | null };

export function changed(timing: GroupTiming, now: number): GroupTiming {
  return { ...timing, firstChangeAt: timing.firstChangeAt ?? now, lastChangeAt: now };
}

/** A save left: no change waits any more. */
export function started(_timing: GroupTiming, now: number): GroupTiming {
  return { firstChangeAt: null, lastChangeAt: null, startedAt: now };
}

/** The group was looked at and had nothing to send: no change waits until the next one. */
export function settled(timing: GroupTiming): GroupTiming {
  return { ...timing, firstChangeAt: null, lastChangeAt: null };
}

/** When the group is due, or null while no change waits. */
export function dueAt({ firstChangeAt, lastChangeAt, startedAt }: GroupTiming): number | null {
  if (firstChangeAt === null || lastChangeAt === null) return null;
  const notBefore = startedAt === null ? Number.NEGATIVE_INFINITY : startedAt + AUTOSAVE.spacingMs;
  return Math.max(Math.min(lastChangeAt + AUTOSAVE.quietMs, firstChangeAt + AUTOSAVE.spacingMs), notBefore);
}

/** The tries of a save that has no answer yet. */
export type RetryState = {
  tries: number;
  lastTryAt: number;
  /** The time a 429 named; 0 without one. */
  notBefore: number;
  /** Answers of 5xx in a row. */
  serverErrors: number;
};

const isServerError = (result: ApiResult<unknown>) => !result.ok && result.kind === "http" && result.status >= 500;

/** True when the answer says nothing about the save: no network, a timeout, 429 and 5xx. */
export function isUnanswered(result: ApiResult<unknown>): boolean {
  if (result.ok) return false;
  return result.kind === "network" || (result.kind === "http" && result.status === 429) || isServerError(result);
}

/** True when the server does not take the body as it is; an earlier try of it may have been stored all the same (AS-14h). */
export const isNotAccepted = (result: ApiResult<unknown>): boolean =>
  !result.ok && result.kind === "http" && [400, 413, 422].includes(result.status);

export function afterNoAnswer(state: RetryState | null, now: number, result: ApiResult<unknown>): RetryState {
  const named = !result.ok && result.kind === "http" && result.status === 429 ? result.retryAfterSeconds : undefined;
  return {
    tries: (state?.tries ?? 0) + 1,
    lastTryAt: now,
    notBefore: named === undefined ? 0 : now + named * 1000,
    serverErrors: isServerError(result) ? (state?.serverErrors ?? 0) + 1 : 0,
  };
}

/** When the save is sent again by the clock; null while the page is out of sight. */
export function nextTryAt(state: RetryState, inSight: boolean): number | null {
  if (!inSight) return null;
  return Math.max(state.lastTryAt + (AUTOSAVE.retryMs[state.tries - 1] ?? AUTOSAVE.repeatMs), state.notBefore);
}

/** When a signal at `now` sends it again. */
export function signalTryAt(state: RetryState | null, now: number): number {
  return state === null ? now : Math.max(now, state.lastTryAt + AUTOSAVE.signalGapMs, state.notBefore);
}
