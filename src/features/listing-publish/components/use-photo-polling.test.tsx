import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePhotoPolling } from "./use-photo-polling";

const SECOND = 1_000;

/** Lets `seconds` pass, with every answer given meanwhile. */
const pass = (seconds: number) => act(async () => void (await vi.advanceTimersByTimeAsync(seconds * SECOND)));

/** Hides or shows the page, as switching the browser tab does. */
function turnPage(state: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}

type Answer = "list" | "newer list" | "failure";

/**
 * The hook over a `read` the test answers: at once with "list", or by hand with `byHand`. `startedAt` holds the second
 * at which each read started, counted from the mount.
 */
function setup(checking: string, { byHand = false } = {}) {
  const mountedAt = Date.now();
  const startedAt: number[] = [];
  const reads: { resolve: (answer: Answer) => void; reject: (reason: Error) => void }[] = [];
  const read = vi.fn(() => {
    startedAt.push((Date.now() - mountedAt) / SECOND);
    return new Promise<Answer>((resolve, reject) => {
      reads.push({ resolve, reject });
      if (!byHand) resolve("list");
    });
  });
  const onAnswer = vi.fn<(answer: Answer, owed: boolean) => void>();
  const view = renderHook((props: { checking: string }) => usePhotoPolling({ checking: props.checking, read, onAnswer }), {
    initialProps: { checking },
  });
  return {
    startedAt,
    onAnswer,
    unmount: view.unmount,
    /** The photos being checked are now these. */
    check: (next: string) => view.rerender({ checking: next }),
    readNow: (owed: boolean) => act(() => view.result.current(owed)),
    answer: (index: number, answer: Answer) => act(async () => reads[index].resolve(answer)),
    breakOff: (index: number) => act(async () => reads[index].reject(new Error("no answer"))),
  };
}

/** `from`, then every `step` seconds up to `to`. */
const every = (step: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);

describe("usePhotoPolling (listing-publish E06-S12, spec section 6, S12-AC-17, E06S12-D17, E06S12-P14)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("polling_checking_everyThreeSecondsThenFifteen: every 3 seconds, the last time two minutes after the start, then every 15 seconds; a poll never counts as following a command", async () => {
    const { startedAt, onAnswer } = setup("A");
    await pass(181);
    expect(startedAt).toEqual([...every(3, 3, 120), 135, 150, 165, 180]);
    expect(onAnswer.mock.calls).toEqual(startedAt.map(() => ["list", false]));
  });

  it("polling_nothingChecking_noRead: with no photo being checked nothing is read, however long the page is open, but for a read that is asked for", async () => {
    const { startedAt, readNow } = setup("");
    await pass(600);
    expect(startedAt).toEqual([]);
    turnPage("hidden");
    turnPage("visible");
    readNow(false);
    await pass(600);
    expect(startedAt).toEqual([600]);
  });

  it("polling_setChanges_startsOver: another set of photos being checked starts the two minutes over", async () => {
    const { startedAt, check } = setup("A");
    await pass(140);
    expect(startedAt.slice(-2)).toEqual([120, 135]);
    check("A B");
    await pass(140);
    expect(startedAt.slice(startedAt.indexOf(135) + 1)).toEqual([...every(3, 143, 260), 275]);
  });

  it("polling_lastPhotoDone_stops: once no photo is being checked the reads end, and they start again with the next one", async () => {
    const { startedAt, check } = setup("A");
    await pass(7);
    check("");
    await pass(300);
    expect(startedAt).toEqual([3, 6]);
    check("B");
    await pass(4);
    expect(startedAt).toEqual([3, 6, 310]);
  });

  it("polling_hidden_waitsThenReadsOnceAtReturn: a page hidden for ten minutes reads nothing meanwhile, once at the return, then at the slow pace", async () => {
    const { startedAt } = setup("A");
    await pass(10);
    turnPage("hidden");
    await pass(600);
    expect(startedAt).toEqual([3, 6, 9]);
    turnPage("visible");
    expect(startedAt).toEqual([3, 6, 9, 610]);
    await pass(31);
    expect(startedAt).toEqual([3, 6, 9, 610, 625, 640]);
  });

  it("polling_failedPoll_goesOnAtItsPace: a poll that fails, or ends without any answer, is followed by the next one as any other", async () => {
    const { startedAt, onAnswer, answer, breakOff } = setup("A", { byHand: true });
    await pass(3);
    await answer(0, "failure");
    await pass(3);
    await breakOff(1);
    await pass(3);
    await answer(2, "list");
    expect(startedAt).toEqual([3, 6, 9]);
    expect(onAnswer.mock.calls).toEqual([
      ["failure", false],
      ["list", false],
    ]);
  });

  it("polling_otherReadRunning_noPollStarts: while another read runs no poll starts, not even for another set of photos or at the return to the page; the next one is timed from its end", async () => {
    const { startedAt, check, readNow, answer } = setup("A", { byHand: true });
    await pass(1);
    readNow(true);
    await pass(30);
    expect(startedAt).toEqual([1]);
    check("A B");
    await pass(30);
    expect(startedAt).toEqual([1]);
    turnPage("hidden");
    turnPage("visible");
    await pass(30);
    expect(startedAt).toEqual([1]);
    await answer(0, "list");
    await pass(4);
    expect(startedAt).toEqual([1, 94]);
  });

  it("reads_whilePollRuns_startAtOnce: a read that is asked for does not wait for the poll that runs", async () => {
    const { startedAt, readNow } = setup("A", { byHand: true });
    await pass(4);
    expect(startedAt).toEqual([3]);
    readNow(true);
    expect(startedAt).toEqual([3, 4]);
    readNow(false);
    expect(startedAt).toEqual([3, 4, 4]);
  });

  it("polling_answerOfAnOlderRead_dropped: only the last read started counts, whether the older one brings a list or fails; the pace runs from the end of the read that counted", async () => {
    const { startedAt, onAnswer, readNow, answer, breakOff } = setup("A", { byHand: true });
    await pass(4);
    readNow(true);
    await pass(1);
    await answer(1, "newer list");
    await pass(1);
    // The poll of second 3 answers after the read of second 4 did.
    await answer(0, "list");
    expect(onAnswer.mock.calls).toEqual([["newer list", true]]);
    await pass(2);
    expect(startedAt).toEqual([3, 4, 8]);

    // It fails before the newer one answers: no answer, and no poll beside the read that still runs.
    await pass(1);
    readNow(true);
    await answer(2, "failure");
    await pass(20);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(startedAt).toEqual([3, 4, 8, 9]);
    await answer(3, "newer list");
    expect(onAnswer.mock.lastCall).toEqual(["newer list", true]);

    // The same for one that ends without an answer.
    await pass(3);
    readNow(false);
    await breakOff(4);
    await pass(20);
    expect(startedAt).toEqual([3, 4, 8, 9, 32, 32]);
    expect(onAnswer).toHaveBeenCalledTimes(2);
  });

  it("reads_replacedCommandRead_dutyPassesOn: a read that replaces one after a command owes its answer, and the read after that owes nothing", async () => {
    const { onAnswer, readNow, answer } = setup("", { byHand: true });
    readNow(true);
    readNow(false);
    readNow(false);
    await answer(0, "failure");
    await answer(1, "failure");
    expect(onAnswer).not.toHaveBeenCalled();
    await answer(2, "failure");
    expect(onAnswer.mock.calls).toEqual([["failure", true]]);
    readNow(false);
    await answer(3, "failure");
    expect(onAnswer.mock.calls).toEqual([
      ["failure", true],
      ["failure", false],
    ]);
  });

  it("reads_unmounted_noAnswerNoTimer: once the section is gone a late answer reaches nobody and nothing is read any more", async () => {
    const waiting = setup("A");
    await pass(1);
    waiting.unmount();
    expect(vi.getTimerCount()).toBe(0);

    const running = setup("A", { byHand: true });
    await pass(3);
    expect(running.startedAt).toEqual([3]);
    running.unmount();
    await running.answer(0, "list");
    turnPage("hidden");
    turnPage("visible");
    await pass(60);
    expect(running.onAnswer).not.toHaveBeenCalled();
    expect([waiting.startedAt, running.startedAt]).toEqual([[], [3]]);
  });
});
