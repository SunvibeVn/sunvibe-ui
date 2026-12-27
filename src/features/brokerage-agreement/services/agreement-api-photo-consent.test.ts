import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import { recordPhotoConsentWithdrawal } from "./agreement-api";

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

// The call goes through `callApi` (the signed-in client of auth, which sends the Bearer and `credentials: 'omit'` on
// every request), with only the path parameter and the body: no option of its own.
describe("photo permission call (brokerage-agreement E05-S9b, spec section 4.1)", () => {
  it("agreementApi_recordPhotoConsentWithdrawal_postsTheGivenBody: one POST of the body as given to the photo-consent-withdrawals path, no data version added, its answer returned as it is", async () => {
    const body: BrokerageAgreementPhotoConsentWithdrawalRequest = {
      type: "INTERIOR",
      reportedOn: "2026-12-20",
      channel: "PHONE_CALL",
      source: "The owner called the office line.",
    };
    const answers: ApiResult<undefined>[] = [
      { ok: true, data: undefined, status: 204, replayed: false },
      { ok: false, kind: "http", status: 409, code: "AGREEMENT_ENDED", fieldErrors: [] },
    ];
    for (const answer of answers) {
      const { calls, callApi } = recording(answer);

      const result = await recordPhotoConsentWithdrawal("A1", body, { callApi: callApi as never });

      expect(result).toBe(answer);
      expect(callApi).toHaveBeenCalledTimes(1);
      expect(calls).toEqual([
        {
          method: "POST",
          path: "/api/v1/staff/brokerage-agreements/{agreementId}/photo-consent-withdrawals",
          options: { params: { path: { agreementId: "A1" } }, body },
        },
      ]);
      expect((calls[0]?.options as { body: object }).body).toBe(body);
    }
  });
});
