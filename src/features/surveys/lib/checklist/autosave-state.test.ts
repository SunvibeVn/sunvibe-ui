import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import { afterNoAnswer, changed, dueAt, type GroupTiming, isUnanswered, nextTryAt, type RetryState, settled, signalTryAt, started } from "./autosave-state";

const NONE: GroupTiming = { firstChangeAt: null, lastChangeAt: null, startedAt: null };
const http = (status: number, retryAfterSeconds?: number): ApiResult<unknown> => ({
  ok: false,
  kind: "http",
  status,
  fieldErrors: [],
  ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
});
const NETWORK: ApiResult<unknown> = { ok: false, kind: "network" };

/** Plays `changes` (ms) against a clock of 100 ms steps; answers when a save started. */
function starts(changes: readonly number[], until: number): number[] {
  const found: number[] = [];
  let timing = NONE;
  for (let now = 0; now <= until; now += 100) {
    if (changes.includes(now)) timing = changed(timing, now);
    const due = dueAt(timing);
    if (due !== null && now >= due) {
      found.push(now);
      timing = started(timing, now);
    }
  }
  return found;
}

describe("when a group is due (survey-checklist AS-D1)", () => {
  it("due_oneChange_after5s", () => {
    expect(dueAt(changed(NONE, 1_000))).toBe(6_000);
    expect(starts([0], 60_000)).toEqual([5_000]);
  });

  it("due_changesWithoutPause_after20s", () => {
    const every500 = Array.from({ length: 121 }, (_, index) => index * 500);
    // Each time 20 s after the first change that waits: the one at 20.5 s is the first after the first save left.
    expect(starts(every500, 60_000)).toEqual([20_000, 40_500]);
  });

  it("due_typePauseTypePause_startsAre20sApart", () => {
    // Typed at 0 and, after a pause of 6 s, at 6 s: the second save waits for the 20 s after the first one's start.
    expect(starts([0, 6_000], 60_000)).toEqual([5_000, 25_000]);
  });

  it("due_nothingWaits_isNull", () => {
    expect(dueAt(NONE)).toBeNull();
    expect(dueAt(started(changed(NONE, 0), 5_000))).toBeNull();
  });

  it("settled_heldGroup_aLaterChangeWaits5sAgain", () => {
    const held = settled(changed(NONE, 0));
    expect(dueAt(held)).toBeNull();
    expect(dueAt(changed(held, 30_000))).toBe(35_000);
    // The last automatic save still counts.
    expect(dueAt(changed(settled(started(changed(NONE, 0), 25_000)), 30_000))).toBe(45_000);
  });
});

describe("which answers say nothing about the save (survey-checklist AS-D7)", () => {
  it("answers_networkTimeout429And5xx_areNoAnswer", () => {
    // A timeout is a network failure for the API client.
    for (const result of [NETWORK, http(429), http(429, 30), http(500), http(503)]) expect(isUnanswered(result)).toBe(true);
  });

  it("answers_400To422And413_areAnswers", () => {
    for (const status of [400, 403, 404, 409, 413, 422]) expect(isUnanswered(http(status))).toBe(false);
    expect(isUnanswered({ ok: true, status: 200, data: {}, replayed: false })).toBe(false);
    expect(isUnanswered({ ok: false, kind: "unavailable" })).toBe(false);
    expect(isUnanswered({ ok: false, kind: "signed-out" })).toBe(false);
  });
});

describe("trying again (survey-checklist AS-D7)", () => {
  it("retry_noAnswerAgain_after5s15s45sThen60s", () => {
    let state: RetryState | null = null;
    let now = 1_000;
    const waits: number[] = [];
    for (let tried = 0; tried < 6; tried += 1) {
      state = afterNoAnswer(state, now, NETWORK);
      const next = nextTryAt(state, true) as number;
      waits.push(next - now);
      now = next;
    }
    expect(waits).toEqual([5_000, 15_000, 45_000, 60_000, 60_000, 60_000]);
  });

  it("retry_outOfSight_isNull", () => {
    expect(nextTryAt(afterNoAnswer(null, 0, NETWORK), false)).toBeNull();
  });

  it("retry_named429_isNeverEarlier", () => {
    const state = afterNoAnswer(null, 1_000, http(429, 30));
    expect(nextTryAt(state, true)).toBe(31_000);
    expect(signalTryAt(state, 7_000)).toBe(31_000);
    // A 429 without a time, and a failure of another kind, name none.
    expect(nextTryAt(afterNoAnswer(null, 1_000, http(429)), true)).toBe(6_000);
    expect(afterNoAnswer(state, 31_000, NETWORK).notBefore).toBe(0);
  });

  it("signal_within5sOfTheLastTry_waitsForItsEnd", () => {
    const state = afterNoAnswer(null, 10_000, NETWORK);
    expect(signalTryAt(state, 12_000)).toBe(15_000);
    expect(signalTryAt(state, 40_000)).toBe(40_000);
    expect(signalTryAt(null, 12_000)).toBe(12_000);
  });

  it("serverErrors_otherFailureBetween_startAgain", () => {
    const after = (...results: ApiResult<unknown>[]) =>
      results.reduce<RetryState | null>((state, result, index) => afterNoAnswer(state, index, result), null)?.serverErrors;
    expect(after(http(500), http(503), http(500))).toBe(3);
    expect(after(http(500), http(503), NETWORK, http(500))).toBe(1);
    expect(after(http(500), http(429))).toBe(0);
  });
});
