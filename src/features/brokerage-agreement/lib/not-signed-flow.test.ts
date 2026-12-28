import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementNotSignedRequest } from "../types";

import { submitNotSigned } from "./not-signed-flow";

const SERVER_TEXT = "server text that is never shown";
const REASON = "The rent is too low.";

const http = (
  status: number,
  code: string,
  extra: { fields?: string[]; correlationId?: string } = {},
): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: (extra.fields ?? []).map((field) => ({ field, message: SERVER_TEXT })),
  ...(extra.correlationId === undefined ? {} : { correlationId: extra.correlationId }),
});

/** Records "Owner did not sign" on version 2 of agreement A1 once, with `reasonText`, against an API that answers `answer`. */
async function notSigned(answer: ApiResult<undefined>, reasonText = REASON) {
  const post = vi.fn(async (agreementId: string, body: BrokerageAgreementNotSignedRequest) => {
    void agreementId;
    void body;
    return answer;
  });
  const outcome = await submitNotSigned("A1", { versionNo: 2, dataVersion: 7, reasonText }, { recordNotSigned: post });
  expect(post).toHaveBeenCalledTimes(1);
  // Neither the server's message nor the reason is part of an outcome (data-fetching rule, BR-17).
  expect(JSON.stringify(outcome)).not.toContain(SERVER_TEXT);
  expect(JSON.stringify(outcome)).not.toContain(REASON);
  return { outcome, post };
}

describe("submitNotSigned (brokerage-agreement E05-S11, spec sections 4.2 and 6, UF-3, UF-8)", () => {
  it("submitNotSigned_eachCode_itsText: each answer is read by status, code and field, never by message", async () => {
    expect((await notSigned({ ok: true, status: 204, replayed: false, data: undefined })).outcome).toEqual({ kind: "recorded" });

    expect((await notSigned(http(400, "VALIDATION_FAILED", { fields: ["reason"] }))).outcome).toEqual({
      kind: "refused",
      reason: "badReason",
    });
    expect((await notSigned(http(403, "AGREEMENT_ASSIGNEE_ONLY"))).outcome).toEqual({ kind: "refused", reason: "notAssignee" });
    expect((await notSigned(http(404, "NOT_FOUND"))).outcome).toEqual({ kind: "refused", reason: "notFound" });
    expect((await notSigned(http(403, "FORBIDDEN"))).outcome).toEqual({ kind: "refused", reason: "notFound" });
    // The page is out of date: a reload notice.
    expect((await notSigned(http(409, "AGREEMENT_NOT_AWAITING_PAPER_RECORD"))).outcome).toEqual({ kind: "refused", reason: "reload" });
    expect((await notSigned(http(409, "CONCURRENT_MODIFICATION", { fields: ["expectedDataVersion"] }))).outcome).toEqual({
      kind: "refused",
      reason: "reload",
    });

    // Anything else is failed, with its support code when it has one.
    expect((await notSigned(http(400, "VALIDATION_FAILED", { fields: ["versionNo"], correlationId: "corr-00000005" }))).outcome).toEqual({
      kind: "failed",
      correlationId: "corr-00000005",
    });
    expect((await notSigned(http(400, "VALIDATION_FAILED", { fields: ["reason", "expectedDataVersion"] }))).outcome).toStrictEqual({
      kind: "failed",
    });
    expect((await notSigned(http(400, "MALFORMED_REQUEST"))).outcome).toStrictEqual({ kind: "failed" });
    expect((await notSigned(http(500, "INTERNAL_ERROR", { correlationId: "corr-00000006" }))).outcome).toEqual({ kind: "unknown", read: false, correlationId: "corr-00000006" });
    expect((await notSigned(http(409, "AGREEMENT_NOT_AWAITING_ACTIVATION"))).outcome).toStrictEqual({ kind: "failed" });
    expect((await notSigned({ ok: false, kind: "network" })).outcome).toStrictEqual({ kind: "unknown", read: false });
    expect((await notSigned({ ok: false, kind: "signed-out" })).outcome).toStrictEqual({ kind: "failed" });
  });

  it("submitNotSigned_lineBreaks_sentAsOneSpace: a reason of several lines goes as one; one over 500 characters as sent is refused before any request (SV-326)", async () => {
    const ok = { ok: true, status: 204, replayed: false, data: undefined } as const;
    const { post } = await notSigned(ok, `${"a".repeat(250)}\n\n\n${"a".repeat(249)}\n`);
    expect(post.mock.calls[0]?.[1]).toStrictEqual({
      expectedDataVersion: 7,
      versionNo: 2,
      reason: `${"a".repeat(250)} ${"a".repeat(249)}`,
    });

    const unsent = vi.fn(async () => ok);
    const reasonText = `${"a".repeat(250)}\n${"a".repeat(250)}`;
    expect(await submitNotSigned("A1", { versionNo: 2, dataVersion: 7, reasonText }, { recordNotSigned: unsent })).toEqual({
      kind: "refused",
      reason: "reasonTooLong",
    });
    expect(unsent).not.toHaveBeenCalled();
    // A blank one is not sent, so its length does not count.
    expect((await notSigned(ok, " ".repeat(600))).post.mock.calls[0]?.[1]).toStrictEqual({ expectedDataVersion: 7, versionNo: 2 });
  });

  it("submitNotSigned_blankReason_sentWithoutReason: a reason is sent as typed, the server trimming it; a blank one is not sent", async () => {
    const typed = await notSigned({ ok: true, status: 204, replayed: false, data: undefined }, `  ${REASON} `);
    expect(typed.post).toHaveBeenCalledWith("A1", { expectedDataVersion: 7, versionNo: 2, reason: `  ${REASON} ` });

    for (const blank of ["", "   ", "\n\t "]) {
      const { post } = await notSigned({ ok: true, status: 204, replayed: false, data: undefined }, blank);
      expect(post.mock.calls[0]?.[1]).toStrictEqual({ expectedDataVersion: 7, versionNo: 2 });
    }
  });
});
