import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import { rereadAfter, runWrite } from "./write-flow";

const http = (status: number, code: string, more: { correlationId?: string; retryAfterSeconds?: number } = {}): ApiResult<string> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: [],
  ...more,
});
/** What the caller makes of an answer that says what became of the write. */
const read = (result: ApiResult<string>) => ({ kind: "read" as const, answer: result.ok ? result.data : result.kind });
const sent = (result: ApiResult<string>) => runWrite(() => Promise.resolve(result), read);

describe("runWrite (SV-523): an answer that says nothing was stored, apart from one that says nothing", () => {
  it("runWrite_known_isReadByTheCaller: a stored write, a refusal and a request that was not let in", async () => {
    expect(await sent({ ok: true, status: 200, replayed: false, data: "x" })).toEqual({ kind: "read", answer: "x" });
    expect(await sent(http(409, "CONCURRENT_MODIFICATION"))).toEqual({ kind: "read", answer: "http" });
    expect(await sent(http(400, "MALFORMED_REQUEST"))).toEqual({ kind: "read", answer: "http" });
    expect(await sent({ ok: false, kind: "signed-out" })).toEqual({ kind: "read", answer: "signed-out" });
    expect(await sent({ ok: false, kind: "unavailable" })).toEqual({ kind: "read", answer: "unavailable" });
  });

  it("runWrite_busy_namesTheWait: the server took nothing", async () => {
    expect(await sent(http(503, "CHANGE_IN_PROGRESS", { retryAfterSeconds: 2, correlationId: "c-1" }))).toEqual({
      kind: "busy",
      wait: { unit: "seconds", count: 2 },
    });
  });

  it("runWrite_noAnswerOrServerError_unknown: a lost answer, a call that throws and every other 5xx, with its support code", async () => {
    expect(await sent({ ok: false, kind: "network" })).toEqual({ kind: "unknown", read: false });
    expect(await runWrite(() => Promise.reject(new TypeError("lost")), read)).toEqual({ kind: "unknown", read: false });
    expect(await sent(http(500, "INTERNAL_ERROR", { correlationId: "c-9" }))).toEqual({ kind: "unknown", read: false, correlationId: "c-9" });
    expect(await sent(http(503, "MEDIA_STORE_UNAVAILABLE"))).toEqual({ kind: "unknown", read: false });
    expect(await sent(http(504, "GATEWAY_TIMEOUT"))).toEqual({ kind: "unknown", read: false });
  });

  it("runWrite_answerTheCallerCannotRead_unknown: the write was sent, so a throw while its answer is read never says that it failed", async () => {
    const answer = Promise.resolve<ApiResult<string>>({ ok: true, status: 201, replayed: false, data: "" });
    const unreadable = () => {
      throw new TypeError("no body");
    };
    expect(await runWrite(() => answer, unreadable)).toEqual({ kind: "unknown", read: false });
  });
});

describe("rereadAfter (SV-523): the screen reads its data again after an outcome nobody knows", () => {
  it("rereadAfter_unknown_readsOnceAndSaysWhetherItDid", async () => {
    const reread = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("no"));
    const unknown = { kind: "unknown" as const, read: false, correlationId: "c-9" };

    expect(await rereadAfter(unknown, reread)).toEqual({ kind: "unknown", read: true, correlationId: "c-9" });
    expect(await rereadAfter(unknown, reread)).toEqual(unknown);
    expect(await rereadAfter(unknown, reread)).toEqual(unknown);
    expect(reread).toHaveBeenCalledTimes(3);
  });

  it("rereadAfter_anyOtherOutcome_readsNothing", async () => {
    const reread = vi.fn();
    const busy = { kind: "busy" as const, wait: { unit: "moment" as const, count: 0 } };

    expect(await rereadAfter(busy, reread)).toBe(busy);
    expect(await rereadAfter({ kind: "failed" as const }, reread)).toEqual({ kind: "failed" });
    expect(reread).not.toHaveBeenCalled();
  });
});
