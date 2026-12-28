import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getLeadHistory, readHistoryPage } from "../services/owner-leads-api";

import { useLeadHistory } from "./use-lead-history";

vi.mock("../services/owner-leads-api", () => ({ getLeadHistory: vi.fn(), readHistoryPage: vi.fn() }));

const answer = (note: string) => ({
  ok: true as const,
  status: 200,
  replayed: false,
  data: { items: [{ type: "NOTE_ADDED" as const, note, occurredAt: "2026-12-01T00:00:00Z" }], totalElements: 60, hasMore: true, nextCursor: "9" },
});

beforeEach(() => {
  vi.mocked(getLeadHistory).mockReset();
  vi.mocked(readHistoryPage).mockReset();
});

describe("useLeadHistory", () => {
  it("does nothing for a lead it no longer shows: a late command of that lead reads and adds nothing", async () => {
    vi.mocked(getLeadHistory).mockImplementation(async (leadId) => answer(`of ${leadId}`));
    const { result, rerender } = renderHook(({ leadId }) => useLeadHistory("U1", leadId), { initialProps: { leadId: "L1" } });
    await act(async () => void (await result.current.open()));
    const first = result.current;
    rerender({ leadId: "L2" });
    // Nothing of the first lead is given out for the second one, not even before its own read starts.
    expect(result.current.history).toBeNull();
    await act(async () => void (await result.current.open()));
    await act(async () => {
      await first.refresh();
      await first.loadOlder();
      await first.add({ type: "NOTE_ADDED", note: "late", occurredAt: "2026-12-02T00:00:00Z" });
    });
    expect(readHistoryPage).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.history?.held?.read.map(({ note }) => note)).toEqual(["of L2"]));
    expect(result.current.history?.held?.added).toEqual([]);
  });

  const refused = (status: number) => ({ ok: false as const, kind: "http" as const, status, fieldErrors: [] });

  it.each([403, 404])("a %s of an older read counts after the newer one has failed (SV-158)", async (status) => {
    let answerOlder = (value: ReturnType<typeof refused>): void => void value;
    vi.mocked(getLeadHistory).mockReturnValue(new Promise((resolve) => (answerOlder = resolve)));
    vi.mocked(readHistoryPage).mockResolvedValue(refused(503));
    const { result } = renderHook(() => useLeadHistory("U1", "L1"));
    let older: ReturnType<typeof result.current.open> = Promise.resolve(null);
    act(() => void (older = result.current.open()));
    await act(async () => void (await result.current.refresh()));
    expect(result.current.history?.failed).not.toBeNull();
    await act(async () => answerOlder(refused(status)));
    expect((await older)?.kind).toBe(status === 403 ? "forbidden" : "not-found");
  });

  it("a 405 is a failed read, and the next read brings the entries", async () => {
    vi.mocked(getLeadHistory).mockResolvedValue(refused(405));
    vi.mocked(readHistoryPage).mockResolvedValue(answer("read again"));
    const { result } = renderHook(() => useLeadHistory("U1", "L1"));
    await act(async () => expect((await result.current.open())?.kind).toBe("retry"));
    expect(result.current.history).toMatchObject({ held: null, failed: { kind: "retry" } });
    await act(async () => expect(await result.current.refresh()).toBeNull());
    expect(result.current.history).toMatchObject({ held: { read: [{ note: "read again" }] }, failed: null });
  });

  it.each([403, 404])("a %s of an older read counts after a 405 of the newer one", async (status) => {
    let answerOlder = (value: ReturnType<typeof refused>): void => void value;
    vi.mocked(getLeadHistory).mockReturnValue(new Promise((resolve) => (answerOlder = resolve)));
    vi.mocked(readHistoryPage).mockResolvedValue(refused(405));
    const { result } = renderHook(() => useLeadHistory("U1", "L1"));
    let older: ReturnType<typeof result.current.open> = Promise.resolve(null);
    act(() => void (older = result.current.open()));
    await act(async () => void (await result.current.refresh()));
    await act(async () => answerOlder(refused(status)));
    expect((await older)?.kind).toBe(status === 403 ? "forbidden" : "not-found");
  });

  it("a late 404 of the lead before says nothing about the one opened since (SV-158)", async () => {
    let answerFirst = (value: ReturnType<typeof refused>): void => void value;
    vi.mocked(getLeadHistory).mockReturnValue(new Promise((resolve) => (answerFirst = resolve)));
    const { result, rerender } = renderHook(({ leadId }) => useLeadHistory("U1", leadId), { initialProps: { leadId: "L1" } });
    let first: ReturnType<typeof result.current.open> = Promise.resolve(null);
    act(() => void (first = result.current.open()));
    rerender({ leadId: "L2" });
    // The new lead's own read has not answered yet: only its opening settles the read before.
    vi.mocked(getLeadHistory).mockReturnValue(new Promise(() => undefined));
    act(() => void result.current.open());
    await act(async () => answerFirst(refused(404)));
    expect(await first).toBeNull();
  });
});
