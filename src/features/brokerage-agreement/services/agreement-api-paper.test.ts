import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementNotSignedRequest, BrokerageAgreementPaperRecordRequest } from "../types";

import { recordNotSigned, recordPaper } from "./agreement-api";

/** A fake `callApi` that runs the request against a client recording each POST, and answers `answer` as it is. */
function recording<T>(answer: ApiResult<T>) {
  const calls: { method: string; path: string; options: unknown }[] = [];
  const client = {
    POST: (path: string, options: unknown) => {
      calls.push({ method: "POST", path, options });
      return Promise.resolve();
    },
  };
  const callApi = vi.fn(async (run: (c: never) => unknown) => {
    await run(client as never);
    return answer as never;
  });
  return { calls, callApi };
}

const NO_CONTENT: ApiResult<undefined> = { ok: true, data: undefined, status: 204, replayed: false };

// Each call goes through `callApi` (the signed-in client of auth, which sends the Bearer and `credentials: 'omit'` on
// every request and lets no call set another value), with only its path parameter and its body: no option of its own.
describe("paper record calls (brokerage-agreement E05-S11, S11-D4, S11-D5)", () => {
  it("recordPaper_body_postsWithOmitCredentials: one POST of the body as given to the paper-records path, through callApi, a 204 answered as it is", async () => {
    const body: BrokerageAgreementPaperRecordRequest = {
      statementVersion: "brokerage-paper-record-2026-12",
      document: {
        type: "ANNEX",
        number: "HDMG-2026/014",
        signedOn: "2026-12-08",
        ownerSignatoryName: "Tran Thi B",
        sunvibeSignatoryName: "Nguyen Van A",
        sunvibeSignatoryTitle: "Director",
      },
      versions: [
        { agreementId: "A1", versionNo: 2, expectedDataVersion: 7 },
        { agreementId: "A2", versionNo: 3, expectedDataVersion: 4 },
      ],
    };
    const { calls, callApi } = recording(NO_CONTENT);

    const result = await recordPaper(body, { callApi: callApi as never });

    expect(result).toBe(NO_CONTENT);
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      { method: "POST", path: "/api/v1/staff/brokerage-agreements/paper-records", options: { body } },
    ]);
  });

  it("recordNotSigned_body_postsToOwnerRefusal: one POST of the body as given to the owner-refusal path of the agreement, through callApi, its answer returned as it is", async () => {
    const body: BrokerageAgreementNotSignedRequest = { expectedDataVersion: 5, versionNo: 1, reason: "The rent is too low." };
    const answer: ApiResult<undefined> = {
      ok: false,
      kind: "http",
      status: 409,
      code: "AGREEMENT_NOT_AWAITING_PAPER_RECORD",
      fieldErrors: [],
    };
    const { calls, callApi } = recording(answer);

    const result = await recordNotSigned("A1", body, { callApi: callApi as never });

    expect(result).toBe(answer);
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      {
        method: "POST",
        path: "/api/v1/staff/brokerage-agreements/{agreementId}/owner-refusal",
        options: { params: { path: { agreementId: "A1" } }, body },
      },
    ]);
  });
});
