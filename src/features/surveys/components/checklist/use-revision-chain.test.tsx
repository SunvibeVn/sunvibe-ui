import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { emptyContent, viewOf } from "../../lib/checklist/fixtures.test-support";

const api = vi.hoisted(() => ({ getChecklist: vi.fn() }));
vi.mock("../../services/checklists-api", () => api);

import { useRevisionChain } from "./use-revision-chain";

const EARLIER = viewOf(emptyContent(), 1, { id: "C1", status: "NEEDS_CHANGES", previousChecklistId: null });

describe("useRevisionChain", () => {
  beforeEach(() => {
    api.getChecklist.mockReset().mockResolvedValue({ ok: true, status: 200, data: EARLIER });
  });

  const opened = async () => {
    const hook = renderHook((props: { firstId: string | null; enabled: boolean }) => useRevisionChain({ userId: "u1", ...props }), {
      initialProps: { firstId: "C1" as string | null, enabled: true },
    });
    await waitFor(() => expect(hook.result.current.chain.state).toBe("ready"));
    return hook;
  };

  it("chain_anotherTabOpened_isKeptAndNotReadAgain", async () => {
    const { result, rerender } = await opened();
    rerender({ firstId: "C1", enabled: false });
    rerender({ firstId: "C1", enabled: true });
    expect(result.current.chain.state).toBe("ready");
    expect(api.getChecklist).toHaveBeenCalledTimes(1);
  });

  it("chain_checklistLeftThePage_isForgotten_andReadAgainOnReturn (SV-158)", async () => {
    const { result, rerender } = await opened();
    rerender({ firstId: null, enabled: false });
    api.getChecklist.mockReturnValue(new Promise(() => undefined));
    rerender({ firstId: "C1", enabled: true });
    await act(async () => undefined);
    expect(result.current.chain).toEqual({ state: "loading" });
    expect(api.getChecklist).toHaveBeenCalledTimes(2);
  });
});
