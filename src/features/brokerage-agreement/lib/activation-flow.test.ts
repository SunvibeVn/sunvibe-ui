import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementActivationRequest } from "../types";

import { activateVersion } from "./activation-flow";

const BODY: BrokerageAgreementActivationRequest = {
  expectedDataVersion: 7,
  versionNo: 2,
  statementVersion: "brokerage-activation-2026-12",
  ownerCalledAt: "2026-12-10T09:30:00+07:00",
};

const http = (
  status: number,
  code: string,
  extra: { fields?: string[]; correlationId?: string } = {},
): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: (extra.fields ?? []).map((field) => ({ field, message: "server text" })),
  ...(extra.correlationId === undefined ? {} : { correlationId: extra.correlationId }),
});

/** Activates version 2 of agreement A1 once, against an API that answers `answer`. */
async function activate(answer: ApiResult<undefined>) {
  const post = vi.fn(async () => answer);
  const outcome = await activateVersion("A1", BODY, { activate: post });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith("A1", BODY);
  // No value of the body is part of an outcome (brokerage-agreement BR-17).
  for (const value of [BODY.ownerCalledAt]) {
    expect(JSON.stringify(outcome)).not.toContain(value);
  }
  return outcome;
}

describe("activateVersion (brokerage-agreement E05-S6, S6-D1, S6-D16, E05S6-P9)", () => {
  it("activationFlow_204_activated: a 204 is activated", async () => {
    expect(await activate({ ok: true, status: 204, replayed: false, data: undefined })).toEqual({ kind: "activated" });
  });

  it("activationFlow_refusals_byCode: each refusal is read by its status and code, never by message, the groups in the answer's order", async () => {
    expect(await activate(http(403, "AGREEMENT_ACTIVATOR_NOT_INDEPENDENT"))).toEqual({ kind: "refused", reason: "notIndependent" });
    expect(await activate(http(409, "AGREEMENT_NOT_AWAITING_ACTIVATION"))).toEqual({ kind: "refused", reason: "reload" });
    expect(await activate(http(409, "AGREEMENT_STATEMENT_OUTDATED"))).toEqual({ kind: "refused", reason: "reload" });
    expect(await activate(http(409, "AGREEMENT_VERSION_PERIOD_ENDED"))).toEqual({ kind: "refused", reason: "periodEnded" });
    expect(
      await activate(http(409, "AGREEMENT_NOT_ELIGIBLE", { fields: ["reasonGroups.OWNER", "reasonGroups.BASIS", "reasonGroups.NEW_GROUP"] })),
    ).toEqual({
      kind: "refused",
      reason: "notEligible",
      groupKeys: ["eligibility.reasons.OWNER", "eligibility.reasons.BASIS", "eligibility.reasons.OTHER"],
    });
    // A stale data version and a lost race without an entry alike.
    expect(await activate(http(409, "CONCURRENT_MODIFICATION", { fields: ["expectedDataVersion"] }))).toEqual({
      kind: "refused",
      reason: "concurrent",
    });
    expect(await activate(http(409, "CONCURRENT_MODIFICATION"))).toEqual({ kind: "refused", reason: "concurrent" });
    expect(await activate(http(404, "NOT_FOUND"))).toEqual({ kind: "refused", reason: "notFound" });
    expect(await activate(http(403, "FORBIDDEN"))).toEqual({ kind: "refused", reason: "notFound" });

    // Any other answer is failed, or unknown after a 5xx or none (SV-523), with its support code when it has one.
    expect(await activate(http(500, "INTERNAL_ERROR", { correlationId: "c-9" }))).toEqual({ kind: "unknown", read: false, correlationId: "c-9" });
    expect(await activate(http(409, "AGREEMENT_NOT_DRAFT"))).toStrictEqual({ kind: "failed" });
    expect(await activate(http(403, "AGREEMENT_NOT_ASSIGNEE"))).toStrictEqual({ kind: "failed" });
    expect(await activate({ ok: false, kind: "network" })).toStrictEqual({ kind: "unknown", read: false });
    expect(await activate({ ok: false, kind: "signed-out" })).toStrictEqual({ kind: "failed" });
  });

  it("activationFlow_badRequest_fieldEntries: a 400 on the call time reads on its field (its window); any other 400 is failed with its support code", async () => {
    expect(await activate(http(400, "VALIDATION_FAILED", { fields: ["ownerCalledAt"] }))).toEqual({
      kind: "refused",
      reason: "fields",
      fields: { ownerCalledAt: "activation.errors.calledAt" },
    });

    expect(await activate(http(400, "VALIDATION_FAILED", { fields: ["versionNo"], correlationId: "c-4" }))).toEqual({
      kind: "failed",
      correlationId: "c-4",
    });
    expect(await activate(http(400, "VALIDATION_FAILED", { fields: ["ownerCalledAt", "statementVersion"], correlationId: "c-5" }))).toEqual({
      kind: "failed",
      correlationId: "c-5",
    });
    expect(await activate(http(400, "MALFORMED_REQUEST", { correlationId: "c-6" }))).toEqual({ kind: "failed", correlationId: "c-6" });
    expect(await activate(http(400, "VALIDATION_FAILED", { correlationId: "c-7" }))).toEqual({ kind: "failed", correlationId: "c-7" });
  });

  it("activationFlow_paperRecordRequired_refusedByCode: a version with no recorded signed agreement is refused by its code, with its text, for a reread (S11-D16)", async () => {
    expect(await activate(http(409, "AGREEMENT_PAPER_RECORD_REQUIRED"))).toEqual({ kind: "refused", reason: "paperRecordRequired" });
  });

  it("activationFlow_feeNameNotAllowed_positionsFromOne: a version with an old English fee name is refused with the places of those fees, counted from 1 in the answer's order; another entry is left out (D9-20)", async () => {
    const fields = ["terms.mandatoryFees[0].name", "terms.mandatoryFees[2].name", "terms.mandatoryFees[1].amount"];
    expect(await activate(http(409, "AGREEMENT_FEE_NAME_NOT_ALLOWED", { fields }))).toStrictEqual({
      kind: "refused",
      reason: "feeNames",
      positions: [1, 3],
    });
  });
});
