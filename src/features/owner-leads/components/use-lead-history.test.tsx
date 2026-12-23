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
});
