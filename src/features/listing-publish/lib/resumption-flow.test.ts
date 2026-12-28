import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingStateChange } from "../types";

import { runResumption } from "./resumption-flow";

const LISTING_ID = "01JG000000000000000000000L";

const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

const resumed = (wentLiveRevisionNo: number | null): ApiResult<ListingStateChange> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, state: "PUBLISHED", dataVersion: 9, wentLiveRevisionNo },
});

async function outcomeOf(result: ApiResult<ListingStateChange>) {
  const resume = vi.fn(async () => result);
  const outcome = await runResumption({ resume }, { listingId: LISTING_ID, dataVersion: 8 });
  return { outcome, resume };
}

describe("resume flow (listing-publish E06-S8, spec sections 4.2 and 6, SU-3)", () => {
  it("resumptionFlow_200_doneWithRevisionPutLive: one request with the data version only; a 200 is done, naming the revision the try put live, or none", async () => {
    const { outcome, resume } = await outcomeOf(resumed(2));
    expect(outcome).toEqual({ kind: "done", wentLiveRevisionNo: 2 });
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledWith(LISTING_ID, 8);
    expect((await outcomeOf(resumed(null))).outcome).toEqual({ kind: "done", wentLiveRevisionNo: null });
  });

  it("resumptionFlow_refusals_sentences: each refusal reads its answer; a 400 data version entry is the changed-meanwhile sentence with a re-read", async () => {
    const rows: [ApiResult<ListingStateChange>, string, boolean][] = [
      [http(400, "VALIDATION_FAILED", ["dataVersion"]), "stops.answers.concurrent", true],
      [http(403, "FORBIDDEN"), "stops.answers.forbidden", false],
      [http(404, "NOT_FOUND"), "stops.answers.notFound", true],
      [http(409, "CONCURRENT_MODIFICATION"), "stops.answers.concurrent", true],
      [http(409, "LISTING_STATE_CONFLICT"), "stops.answers.stateConflict", true],
      [http(409, "LISTING_ARCHIVED"), "stops.answers.archived", false],
      [http(409, "SOMETHING_NEW"), "stops.answers.failed", false],
    ];
    for (const [result, sentenceKey, reread] of rows) {
      expect((await outcomeOf(result)).outcome).toMatchObject({ kind: "sentence", sentenceKey, reread });
    }
  });

  it("resumptionFlow_unsure_busyOrUnknown: a busy server stored nothing; no answer and any other 5xx leave the outcome unknown, not yet read again (SV-523)", async () => {
    expect((await outcomeOf(http(503, "CHANGE_IN_PROGRESS"))).outcome).toMatchObject({ kind: "busy" });
    for (const result of [http(500, "INTERNAL_ERROR"), http(503, "SERVICE_UNAVAILABLE"), { ok: false, kind: "network" }] as ApiResult<ListingStateChange>[]) {
      expect((await outcomeOf(result)).outcome).toEqual({ kind: "unknown", read: false });
    }
  });

  it("resumptionFlow_session_silent: a session answer shows nothing", async () => {
    expect((await outcomeOf({ ok: false, kind: "signed-out" })).outcome).toEqual({ kind: "silent" });
    expect((await outcomeOf({ ok: false, kind: "unavailable", retryAfterSeconds: 30 })).outcome).toEqual({ kind: "silent" });
  });
});
