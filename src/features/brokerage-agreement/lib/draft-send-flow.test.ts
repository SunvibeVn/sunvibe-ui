import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import { sendDraft } from "./draft-send-flow";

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

/** Sends the draft of agreement A1 at data version 3 once, against an API that answers `answer`. */
async function send(answer: ApiResult<undefined>) {
  const submitDraft = vi.fn(async () => answer);
  const outcome = await sendDraft("A1", 3, { submitDraft });
  expect(submitDraft).toHaveBeenCalledTimes(1);
  expect(submitDraft).toHaveBeenCalledWith("A1", { expectedDataVersion: 3 });
  return outcome;
}

describe("sendDraft (brokerage-agreement E05-S4, S4-D2, S4-D6, S4-D11)", () => {
  it("draftSendFlow_204_sent: a 204 is sent", async () => {
    expect(await send({ ok: true, status: 204, replayed: false, data: undefined })).toEqual({ kind: "sent" });
  });

  it("draftSendFlow_refusals_byCode: each refusal is read by its status and code, never by message, with the parts and groups in the answer's order", async () => {
    expect(
      await send(
        http(409, "AGREEMENT_VERSION_INCOMPLETE", {
          fields: ["photoConsent", "terms.deposit", "feePolicy.formula", "feePolicy.protectionDays", "feePolicy.newPart"],
        }),
      ),
    ).toEqual({
      kind: "refused",
      reason: "incomplete",
      partKeys: ["send.part.photoConsent", "send.part.deposit", "send.part.formula", "send.part.protectionDays", "send.part.OTHER"],
    });
    expect(
      await send(http(409, "AGREEMENT_NOT_ELIGIBLE", { fields: ["reasonGroups.BASIS", "reasonGroups.OWNER", "reasonGroups.NEW_GROUP"] })),
    ).toEqual({
      kind: "refused",
      reason: "notEligible",
      groupKeys: ["eligibility.reasons.BASIS", "eligibility.reasons.OWNER", "eligibility.reasons.OTHER"],
    });
    expect(await send(http(409, "AGREEMENT_NOT_DRAFT"))).toEqual({ kind: "refused", reason: "notDraft" });
    expect(await send(http(409, "CONCURRENT_MODIFICATION", { fields: ["expectedDataVersion"] }))).toEqual({
      kind: "refused",
      reason: "stale",
    });
    expect(await send(http(409, "CONCURRENT_MODIFICATION"))).toEqual({ kind: "refused", reason: "stale" });
    expect(await send(http(409, "AGREEMENT_SENDING_NOT_AVAILABLE"))).toEqual({ kind: "refused", reason: "sendingOff" });
    expect(await send(http(403, "AGREEMENT_NOT_ASSIGNEE"))).toEqual({ kind: "refused", reason: "notAssignee" });
    expect(await send(http(404, "NOT_FOUND"))).toEqual({ kind: "refused", reason: "notFound" });
    expect(await send(http(403, "FORBIDDEN"))).toEqual({ kind: "refused", reason: "notFound" });
  });

  it("draftSendFlow_otherError_failedOrUnknown: any other answer is failed, or unknown after a 5xx or none (SV-523), with its support code when it has one", async () => {
    expect(await send(http(500, "INTERNAL_ERROR", { correlationId: "c-9" }))).toEqual({ kind: "unknown", read: false, correlationId: "c-9" });
    expect(await send(http(400, "VALIDATION_FAILED", { fields: ["expectedDataVersion"], correlationId: "c-8" }))).toEqual({
      kind: "failed",
      correlationId: "c-8",
    });
    expect(await send(http(400, "MALFORMED_REQUEST"))).toStrictEqual({ kind: "failed" });
    expect(await send(http(409, "AGREEMENT_EXISTS"))).toStrictEqual({ kind: "failed" });
    expect(await send({ ok: false, kind: "network" })).toStrictEqual({ kind: "unknown", read: false });
    expect(await send({ ok: false, kind: "signed-out" })).toStrictEqual({ kind: "failed" });
    expect(await send({ ok: false, kind: "unavailable" })).toStrictEqual({ kind: "failed" });
  });

  it("draftSendFlow_feeNameNotAllowed_positionsFromOne: a fee name not in Vietnamese is refused with the places of those fees, counted from 1 in the answer's order; another entry is left out (D9-20)", async () => {
    const fields = ["terms.mandatoryFees[0].name", "terms.mandatoryFees[2].name", "terms.deposit"];
    expect(await send(http(409, "AGREEMENT_FEE_NAME_NOT_ALLOWED", { fields }))).toStrictEqual({
      kind: "refused",
      reason: "feeNames",
      positions: [1, 3],
    });
  });
});
