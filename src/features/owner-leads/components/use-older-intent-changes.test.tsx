import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readIntentChangePage } from "../services/owner-leads-api";

import { useOlderIntentChanges } from "./use-older-intent-changes";

vi.mock("../services/owner-leads-api", () => ({ readIntentChangePage: vi.fn() }));

type Answer = Awaited<ReturnType<typeof readIntentChangePage>>;
/** A page with the changes to the cycles `from` down to `to`. */
const page = (from: number, to: number, hasMore: boolean): Answer => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { items: Array.from({ length: from - to + 1 }, (_, index) => ({ newIntentCycle: from - index })), hasMore },
});
const refused = (status: number): Answer => ({ ok: false, kind: "http", status, fieldErrors: [], correlationId: "c-1" });

/** 45 changes, to the cycles 2 to 46; the lead shows those from cycle 27 on. */
const DETAIL = { total: 45, lowestCycle: 27 };
type Props = { userId: string; leadId: string; detail: typeof DETAIL | null };

async function openHook(props: Partial<Props> = {}) {
  const drawn = renderHook(({ userId, leadId, detail }: Props) => useOlderIntentChanges(userId, leadId, detail), {
    initialProps: { userId: "U1", leadId: "L1", detail: DETAIL, ...props },
  });
  act(() => drawn.result.current.open());
  return drawn;
}
type Hook = Awaited<ReturnType<typeof openHook>>["result"];

/** The reads that are held, in the order they were sent. */
let held: ((answer: Answer) => void)[] = [];
/** Asks for older changes; `end` lets the read of it answer and gives what `loadOlder` gave back. */
function ask(result: Hook) {
  let read: ReturnType<Hook["current"]["loadOlder"]> = Promise.resolve(null);
  const index = held.length;
  act(() => void (read = result.current.loadOlder()));
  return async (answer: Answer) => {
    await act(async () => held[index](answer));
    return read;
  };
}
const cycles = (result: Hook) => result.current.held?.changes.map((change) => change.newIntentCycle) ?? [];
const span = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => from - index);
const asked = () => vi.mocked(readIntentChangePage).mock.calls;

beforeEach(() => {
  held = [];
  vi.mocked(readIntentChangePage)
    .mockReset()
    .mockImplementation(() => new Promise((resolve) => held.push(resolve)));
});

describe("useOlderIntentChanges", () => {
  it("olderChanges_opened_readsNothing", async () => {
    const { result } = await openHook();
    expect(asked()).toEqual([]);
    expect(result.current.held).toBeNull();
  });

  it("olderChanges_twoPages_eachIsAskedBehindTheLowestCycleHeld", async () => {
    const { result } = await openHook();
    expect(await ask(result)(page(26, 7, true))).toBeNull();
    expect([cycles(result), result.current.held?.hasMore]).toEqual([span(26, 7), true]);
    await ask(result)(page(6, 2, false));
    expect([cycles(result), result.current.held?.hasMore]).toEqual([span(26, 2), false]);
    expect(asked()).toEqual([["L1", 27], ["L1", 7]]);
    // There is nothing older: no further read.
    ask(result);
    expect(asked()).toHaveLength(2);
  });

  it("olderChanges_askedTwiceAtOnce_sendsOneRead", async () => {
    const { result } = await openHook();
    const end = ask(result);
    expect(result.current.held?.older).toBe("loading");
    ask(result);
    expect(asked()).toHaveLength(1);
    await end(page(26, 7, true));
    expect(result.current.held?.older).toBe("idle");
  });

  it.each([null, { total: 46, lowestCycle: 28 }])("olderChanges_anotherTotal_closesThePagesReadBefore (%o)", async (detail) => {
    const { result, rerender } = await openHook();
    await ask(result)(page(26, 7, true));
    rerender({ userId: "U1", leadId: "L1", detail });
    expect(result.current.held).toBeNull();
    if (detail === null) return;
    await ask(result)(page(27, 8, true));
    expect(asked()).toEqual([["L1", 27], ["L1", 28]]);
    expect(cycles(result)).toEqual(span(27, 8));
  });

  it("olderChanges_rowsAfterTheTotalChanged_areDropped_alsoWhenTheNewListWasAskedFor", async () => {
    const { result, rerender } = await openHook();
    const endOld = ask(result);
    rerender({ userId: "U1", leadId: "L1", detail: { total: 46, lowestCycle: 28 } });
    expect(result.current.held).toBeNull();
    const endNew = ask(result);
    expect(await endOld(page(26, 7, true))).toBeNull();
    expect([cycles(result), result.current.held?.older]).toEqual([[], "loading"]);
    await endNew(page(27, 8, true));
    expect(cycles(result)).toEqual(span(27, 8));
  });

  it.each([
    [403, "forbidden"],
    [404, "not-found"],
    [503, undefined],
  ])("olderChanges_a%sAfterTheTotalChanged_countsOnlyAsARefusal", async (status, kind) => {
    const { result, rerender } = await openHook();
    const end = ask(result);
    rerender({ userId: "U1", leadId: "L1", detail: { total: 46, lowestCycle: 28 } });
    expect((await end(refused(status)))?.kind).toBe(kind);
    expect(result.current.held).toBeNull();
  });

  it.each([
    ["rows", page(26, 7, true), undefined],
    ["a 403", refused(403), "forbidden"],
    ["a 404", refused(404), "not-found"],
    ["a 503", refused(503), undefined],
  ] as const)("olderChanges_forgotten_%s, only a refusal is given back", async (_name, answer, kind) => {
    const { result } = await openHook();
    const end = ask(result);
    act(() => result.current.forget());
    expect((await end(answer))?.kind).toBe(kind);
    expect(result.current.held).toBeNull();
  });

  it.each([
    ["rows", page(26, 7, true)],
    ["a 403", refused(403)],
    ["a 404", refused(404)],
  ] as const)("olderChanges_openedAgain_%s of the visit before changes nothing", async (_name, answer) => {
    const { result } = await openHook();
    const end = ask(result);
    act(() => result.current.forget());
    act(() => result.current.open());
    expect(await end(answer)).toBeNull();
    expect(result.current.held).toBeNull();
  });

  it.each([
    ["anotherLead_rows", { leadId: "L2" }, page(6, 2, false)],
    ["anotherLead_a404", { leadId: "L2" }, refused(404)],
    ["anotherUser_rows", { userId: "U2" }, page(6, 2, false)],
    ["anotherUser_a403", { userId: "U2" }, refused(403)],
    ["anotherUser_a404", { userId: "U2" }, refused(404)],
  ])("olderChanges_%s_ofTheOneBefore_changeNothing", async (_name, next, answer) => {
    const { result, rerender } = await openHook();
    await ask(result)(page(26, 7, true));
    const first = result.current;
    const end = ask(result);
    rerender({ userId: "U1", leadId: "L1", detail: DETAIL, ...next });
    expect(result.current.held).toBeNull();
    act(() => result.current.open());
    expect(await end(answer)).toBeNull();
    await act(async () => expect(await first.loadOlder()).toBeNull());
    expect(asked()).toEqual([["L1", 27], ["L1", 7]]);
    expect(result.current.held).toBeNull();
  });

  it("olderChanges_droppedWhileTheTotalWasMissing_canBeAskedForAgain", async () => {
    const { result, rerender } = await openHook();
    const end = ask(result);
    rerender({ userId: "U1", leadId: "L1", detail: null });
    await end(page(26, 7, true));
    rerender({ userId: "U1", leadId: "L1", detail: DETAIL });
    expect(result.current.held?.older).not.toBe("loading");
    await ask(result)(page(26, 7, true));
    expect([cycles(result), asked()]).toEqual([span(26, 7), [["L1", 27], ["L1", 27]]]);
  });

  it("olderChanges_aFailure_keepsThePages_andTheNextCallAsksForTheSamePage", async () => {
    const { result } = await openHook();
    await ask(result)(page(26, 7, true));
    expect((await ask(result)(refused(503)))?.kind).toBe("retry");
    expect(cycles(result)).toEqual(span(26, 7));
    expect(result.current.held?.older).toMatchObject({ kind: "retry", correlationId: "c-1" });
    await ask(result)(page(6, 2, false));
    expect(asked()).toEqual([["L1", 27], ["L1", 7], ["L1", 7]]);
    expect([cycles(result), result.current.held?.older]).toEqual([span(26, 2), "idle"]);
  });

  it.each(["signed-out", "unavailable"] as const)("olderChanges_%s_isLeftToTheSessionScreens", async (kind) => {
    const { result } = await openHook();
    expect((await ask(result)({ ok: false, kind }))?.kind).toBe(kind);
    expect(result.current.held?.older).toBe("idle");
  });

  it("olderChanges_forgottenOrWithoutADetail_asksForNothing", async () => {
    const { result, rerender } = await openHook();
    rerender({ userId: "U1", leadId: "L1", detail: null });
    ask(result);
    rerender({ userId: "U1", leadId: "L1", detail: DETAIL });
    act(() => result.current.forget());
    ask(result);
    expect(asked()).toEqual([]);
  });
});
