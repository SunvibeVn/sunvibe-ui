import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

import { runTakedown } from "./takedown-flow";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const LISTING_ID = "01JG000000000000000000000L";
const VALUES = { reasonGroup: "SUSPECTED_FRAUD", note: "Ảnh lấy từ tin khác." };

const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

async function outcomeOf(result: ApiResult<ListingStateChange>, values = VALUES) {
  const takeDown = vi.fn(async () => result);
  const outcome = await runTakedown({ takeDown }, { listingId: LISTING_ID, values, dataVersion: 9 });
  return { outcome, takeDown };
}

describe("urgent unpublish flow (listing-publish E06-S8, spec sections 4.3 and 6, SU-2)", () => {
  it("takedownFlow_200_doneOneRequest: one request with the data version, the safety group and the note as typed; a 200 is done", async () => {
    const { outcome, takeDown } = await outcomeOf({
      ok: true,
      status: 200,
      replayed: false,
      data: { listingId: LISTING_ID, state: "URGENTLY_UNPUBLISHED", dataVersion: 10, wentLiveRevisionNo: null },
    });
    expect(outcome).toEqual({ kind: "done", wentLiveRevisionNo: null });
    expect(takeDown).toHaveBeenCalledTimes(1);
    expect(takeDown).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 9, reasonGroup: "SUSPECTED_FRAUD", note: "Ảnh lấy từ tin khác." });
  });

  it("takedownFlow_invalidValues_fieldsNoRequest: no group, a pause group or a blank note are the fields' problems and nothing is sent", async () => {
    for (const [values, fieldErrors] of [
      [{ reasonGroup: "", note: "" }, { reasonGroup: "reasonGroup", note: "noteRequired" }],
      [{ reasonGroup: "OWNER_DEFERRAL", note: "x" }, { reasonGroup: "reasonGroup" }],
      [{ reasonGroup: "COMPLAINT", note: "" }, { note: "noteRequired" }],
    ] as const) {
      const { outcome, takeDown } = await outcomeOf(http(500, "INTERNAL_ERROR"), values);
      expect(outcome).toEqual({ kind: "fields", fieldErrors });
      expect(takeDown).not.toHaveBeenCalled();
    }
  });

  it("takedownFlow_unsure_busyOrUnknown: a busy server stored nothing; no answer and any other 5xx leave the outcome unknown, not yet read again (SV-523)", async () => {
    expect((await outcomeOf(http(503, "CHANGE_IN_PROGRESS"))).outcome).toMatchObject({ kind: "busy" });
    for (const result of [http(500, "INTERNAL_ERROR"), http(503, "SERVICE_UNAVAILABLE"), { ok: false, kind: "network" }] as ApiResult<ListingStateChange>[]) {
      expect((await outcomeOf(result)).outcome).toEqual({ kind: "unknown", read: false });
    }
  });

  it("takedownFlow_answers_fieldsAndSentences: a 400 note entry is the note's problem; 409 CONCURRENT_MODIFICATION keeps the values and re-reads; LISTING_STATE_CONFLICT re-reads", async () => {
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["note"]))).outcome).toEqual({ kind: "fields", fieldErrors: { note: "note" } });
    const concurrent = (await outcomeOf(http(409, "CONCURRENT_MODIFICATION"))).outcome;
    expect(concurrent).toMatchObject({ kind: "sentence", reread: true, keepValues: true });
    if (concurrent.kind === "sentence") expect(t(concurrent.sentenceKey)).toBe("The listing changed meanwhile. Check it and send again.");
    const conflict = (await outcomeOf(http(409, "LISTING_STATE_CONFLICT"))).outcome;
    expect(conflict).toMatchObject({ kind: "sentence", reread: true, keepValues: false });
    if (conflict.kind === "sentence") expect(t(conflict.sentenceKey)).toBe("This no longer applies to the listing's state.");
    expect((await outcomeOf(http(403, "FORBIDDEN"))).outcome).toMatchObject({ kind: "sentence", sentenceKey: "stops.answers.forbidden" });
  });

  it("takedownFlow_session_silent: a session answer shows nothing", async () => {
    expect((await outcomeOf({ ok: false, kind: "signed-out" })).outcome).toEqual({ kind: "silent" });
    expect((await outcomeOf({ ok: false, kind: "unavailable", retryAfterSeconds: 30 })).outcome).toEqual({ kind: "silent" });
  });
});
