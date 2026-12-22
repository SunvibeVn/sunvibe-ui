import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";

const { session } = vi.hoisted(() => ({ session: { current: { status: "signed-in", user: null } as SessionSnapshot } }));
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => session.current,
}));

import { useSessionReturn } from "./use-session-return";

const user = { userId: "u1" } as SessionSnapshot["user"];
beforeEach(() => {
  session.current = { status: "signed-in", user };
});

describe("useSessionReturn (SV-191)", () => {
  /** Shows the hook each status in turn. */
  function through(...statuses: SessionSnapshot["status"][]) {
    const onReturn = vi.fn();
    const { rerender } = renderHook(() => useSessionReturn(onReturn));
    for (const status of statuses) {
      session.current = { status, user };
      rerender();
    }
    return onReturn;
  }

  it("tells the page once when the session is back after an outage", () => {
    expect(through("unavailable", "restoring")).not.toHaveBeenCalled();
    expect(through("unavailable", "restoring", "signed-in")).toHaveBeenCalledTimes(1);
    expect(through("unavailable", "restoring", "unavailable", "restoring", "signed-in", "signed-in")).toHaveBeenCalledTimes(1);
    expect(through("unavailable", "signed-in", "unavailable", "signed-in")).toHaveBeenCalledTimes(2);
    // Restored again later without an outage.
    expect(through("unavailable", "signed-in", "restoring", "signed-in")).toHaveBeenCalledTimes(1);
  });

  it("not for the first sign-in of the page, nor after a session that ended", () => {
    session.current = { status: "restoring", user: null };
    expect(through("signed-in")).not.toHaveBeenCalled();
    expect(through("unavailable", "signed-out")).not.toHaveBeenCalled();
  });
});
