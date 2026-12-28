import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useAwaitedRead } from "./use-awaited-read";

describe("useAwaitedRead (SV-523): a command waits for a read that an effect makes", () => {
  it("useAwaitedRead_answered_saysWhetherItRead: the read begun after the question answers it", async () => {
    const { result } = renderHook(() => useAwaitedRead());
    const start = vi.fn();
    const first = result.current.ask(start);
    result.current.begin()(true);
    const second = result.current.ask(start);
    result.current.begin()(false);

    expect([await first, await second]).toEqual([true, false]);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("useAwaitedRead_readUnderWay_doesNotAnswer: a read begun before the question may hold what was there before the command", async () => {
    const { result } = renderHook(() => useAwaitedRead());
    const older = result.current.begin();
    const answered = vi.fn();
    void result.current.ask(() => undefined).then(answered);
    await act(async () => older(true));
    expect(answered).not.toHaveBeenCalled();

    const newer = result.current.begin();
    await act(async () => newer(true));
    expect(answered).toHaveBeenCalledWith(true);
  });

  it("useAwaitedRead_componentGone_neverLeftWaiting: a question open when the component goes, or asked after, is answered with no read", async () => {
    const { result, unmount } = renderHook(() => useAwaitedRead());
    const { ask } = result.current;
    const open = ask(() => undefined);
    unmount();
    const start = vi.fn();

    expect([await open, await ask(start)]).toEqual([false, false]);
    expect(start).not.toHaveBeenCalled();
  });
});
