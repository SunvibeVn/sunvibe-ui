import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import { sendPhotoConsentWithdrawal } from "./photo-consent-withdrawal-flow";

type Extra = { fields?: string[]; correlationId?: string; retryAfterSeconds?: number };

const http = (status: number, code?: string, { fields = [], ...rest }: Extra = {}): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  ...(code === undefined ? {} : { code }),
  fieldErrors: fields.map((field) => ({ field, message: "server text" })),
  ...rest,
});

const OK: ApiResult<undefined> = { ok: true, status: 204, replayed: false, data: undefined };

const BODY: BrokerageAgreementPhotoConsentWithdrawalRequest = {
  type: "INTERIOR",
  reportedOn: "2026-12-20",
  channel: "PHONE_CALL",
  source: "The owner called the office line.",
};

/** Records the withdrawal on agreement A1 once with `BODY`, against an API that answers `answer` or throws it. */
async function run(answer: ApiResult<undefined> | Error) {
  const post = vi.fn(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const outcome = await sendPhotoConsentWithdrawal("A1", BODY, { recordPhotoConsentWithdrawal: post });
  expect(post.mock.calls).toEqual([["A1", BODY]]);
  return outcome;
}

describe("sendPhotoConsentWithdrawal (brokerage-agreement E05-S9b, S9b-D13, S9b-D15, UF-2)", () => {
  it("photoConsentWithdrawalFlow_sharedOutcomes_asTheStops: the answers the four stops share are read as they read them, by status, code and field", async () => {
    expect(await run(OK)).toStrictEqual({ kind: "done" });
    expect(await run(http(400, "VALIDATION_FAILED", { fields: ["reportedOn"] }))).toStrictEqual({ kind: "fields", fields: ["reportedOn"] });
    expect(await run(http(409, "CONCURRENT_MODIFICATION"))).toStrictEqual({ kind: "concurrent" });
    for (const [status, code] of [
      [403, "FORBIDDEN"],
      [409, "AGREEMENT_ENDED"],
      [409, "SOMETHING_NEW"],
    ] as const) {
      expect(await run(http(status, code))).toStrictEqual({ kind: "changed", code });
    }
    expect(await run(http(404, "NOT_FOUND"))).toStrictEqual({ kind: "notFound" });
  });

  it("photoConsentWithdrawalFlow_changeInProgress_busyWithItsWait: a 503 because another change holds the rows says how long to wait", async () => {
    expect(await run(http(503, "CHANGE_IN_PROGRESS", { retryAfterSeconds: 2, correlationId: "c-3" }))).toStrictEqual({
      kind: "busy",
      wait: { unit: "seconds", count: 2 },
    });
    expect(await run(http(503, "CHANGE_IN_PROGRESS"))).toStrictEqual({ kind: "busy", wait: { unit: "moment", count: 0 } });
  });

  it("photoConsentWithdrawalFlow_noAnswerThrowOrOther5xx_unknown: with no answer, a call that throws or any other server error nobody can tell whether the record was stored", async () => {
    expect(await run({ ok: false, kind: "network" })).toStrictEqual({ kind: "unknown", read: false });
    expect(await run(new Error("The owner called the office line."))).toStrictEqual({ kind: "unknown", read: false });
    expect(await run(http(500, "INTERNAL_ERROR", { correlationId: "c-9" }))).toStrictEqual({ kind: "unknown", read: false, correlationId: "c-9" });
    expect(await run(http(504))).toStrictEqual({ kind: "unknown", read: false });
    expect(await run(http(503, "SERVICE_UNAVAILABLE"))).toStrictEqual({ kind: "unknown", read: false });
    expect(await run(http(503))).toStrictEqual({ kind: "unknown", read: false });
  });

  it("photoConsentWithdrawalFlow_refusedWithoutOwnText_failed: a 400 without entries, a 413 and a call the session could not authorize were refused, so nothing is unknown", async () => {
    expect(await run(http(400, "MALFORMED_REQUEST", { correlationId: "c-4" }))).toStrictEqual({ kind: "failed", correlationId: "c-4" });
    expect(await run(http(413, "PAYLOAD_TOO_LARGE"))).toStrictEqual({ kind: "failed" });
    expect(await run({ ok: false, kind: "signed-out" })).toStrictEqual({ kind: "failed" });
    expect(await run({ ok: false, kind: "unavailable", retryAfterSeconds: 5 })).toStrictEqual({ kind: "failed" });
  });

  it("photoConsentWithdrawalFlow_outcomes_holdNoBodyValue: no outcome holds a value of the body, which is private (BR-17)", async () => {
    const answers = [
      OK,
      http(400, "VALIDATION_FAILED", { fields: ["type", "reportedOn", "channel", "source"] }),
      http(404, "NOT_FOUND"),
      http(409, "AGREEMENT_ENDED"),
      http(500, "INTERNAL_ERROR", { correlationId: "c-9" }),
      http(503, "CHANGE_IN_PROGRESS", { retryAfterSeconds: 2 }),
      { ok: false, kind: "network" } as const,
      new Error(Object.values(BODY).join(" ")),
    ];
    for (const answer of answers) {
      const text = JSON.stringify(await run(answer));
      for (const value of Object.values(BODY)) expect(text).not.toContain(value);
    }
  });
});
