import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

import { runReinstatement } from "./reinstatement-flow";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const LISTING_ID = "01JG000000000000000000000L";

const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "The caller may not decide this revision." })),
});

async function outcomeOf(result: ApiResult<ListingStateChange>, note = " Đã kiểm tra với chủ nhà.\n") {
  const reinstate = vi.fn(async () => result);
  const outcome = await runReinstatement({ reinstate }, { listingId: LISTING_ID, values: { note }, dataVersion: 10 });
  return { outcome, reinstate };
}

describe("reinstatement flow (listing-publish E06-S8, spec sections 4.4 and 6, E-14, SU-3)", () => {
  it("reinstatementFlow_200_doneWithRevisionPutLive: one request with the data version and the note as typed; a 200 is done, naming the revision the try put live, or none", async () => {
    const { outcome, reinstate } = await outcomeOf({
      ok: true,
      status: 200,
      replayed: false,
      data: { listingId: LISTING_ID, state: "PUBLISHED", dataVersion: 11, wentLiveRevisionNo: 3 },
    });
    expect(outcome).toEqual({ kind: "done", wentLiveRevisionNo: 3 });
    expect(reinstate).toHaveBeenCalledTimes(1);
    expect(reinstate).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 10, note: " Đã kiểm tra với chủ nhà.\n" });
  });

  it("reinstatementFlow_blankNote_fieldsNoRequest: a blank note is the note's problem and nothing is sent", async () => {
    const { outcome, reinstate } = await outcomeOf(http(500, "INTERNAL_ERROR"), "  \r\n");
    expect(outcome).toEqual({ kind: "fields", fieldErrors: { note: "noteRequired" } });
    expect(reinstate).not.toHaveBeenCalled();
  });

  it("reinstatementFlow_unsure_busyOrUnknown: a busy server stored nothing; no answer and any other 5xx leave the outcome unknown, not yet read again (SV-523)", async () => {
    expect((await outcomeOf(http(503, "CHANGE_IN_PROGRESS"))).outcome).toMatchObject({ kind: "busy" });
    for (const result of [http(500, "INTERNAL_ERROR"), http(503, "SERVICE_UNAVAILABLE"), { ok: false, kind: "network" }] as ApiResult<ListingStateChange>[]) {
      expect((await outcomeOf(result)).outcome).toEqual({ kind: "unknown", read: false });
    }
  });

  it("reinstatementFlow_notIndependent_reasonsInOrder: 403 REVIEWER_NOT_INDEPENDENT lists its reasons.<R> entries in the answer's order, by code, never by its message", async () => {
    const both = (await outcomeOf(http(403, "REVIEWER_NOT_INDEPENDENT", ["reasons.AUTHOR", "reasons.ASSIGNED_SALE"]))).outcome;
    expect(both).toEqual({ kind: "notIndependent", reasonKeys: ["stops.notEligibleReasons.AUTHOR", "stops.notEligibleReasons.ASSIGNED_SALE"] });
    if (both.kind === "notIndependent") {
      expect(both.reasonKeys.map((key) => t(key))).toEqual(["You created or edited its live revision.", "You are its assigned Sale."]);
    }
    expect((await outcomeOf(http(403, "REVIEWER_NOT_INDEPENDENT", ["reasons.ASSIGNED_SALE"]))).outcome).toEqual({
      kind: "notIndependent",
      reasonKeys: ["stops.notEligibleReasons.ASSIGNED_SALE"],
    });
    expect((await outcomeOf(http(403, "REVIEWER_NOT_INDEPENDENT", ["reasons.NEW_REASON", "other"]))).outcome).toEqual({
      kind: "notIndependent",
      reasonKeys: ["stops.unknown"],
    });
    // Another 403 is the plain refusal.
    expect((await outcomeOf(http(403, "FORBIDDEN"))).outcome).toMatchObject({ kind: "sentence", sentenceKey: "stops.answers.forbidden" });
  });

  it("reinstatementFlow_answers_fieldsAndSentences: a 400 note entry is the note's problem; 409 CONCURRENT_MODIFICATION keeps the note and re-reads; 409 LISTING_STATE_CONFLICT re-reads", async () => {
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["note"]))).outcome).toEqual({ kind: "fields", fieldErrors: { note: "note" } });
    expect((await outcomeOf(http(409, "CONCURRENT_MODIFICATION"))).outcome).toEqual({
      kind: "sentence",
      sentenceKey: "stops.answers.concurrent",
      reread: true,
      keepValues: true,
    });
    expect((await outcomeOf(http(409, "LISTING_STATE_CONFLICT"))).outcome).toEqual({
      kind: "sentence",
      sentenceKey: "stops.answers.stateConflict",
      reread: true,
      keepValues: false,
    });
  });

  it("reinstatementFlow_session_silent: a session answer shows nothing", async () => {
    expect((await outcomeOf({ ok: false, kind: "signed-out" })).outcome).toEqual({ kind: "silent" });
    expect((await outcomeOf({ ok: false, kind: "unavailable", retryAfterSeconds: 30 })).outcome).toEqual({ kind: "silent" });
  });
});
