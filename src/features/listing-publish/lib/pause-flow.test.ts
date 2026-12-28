import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

import { runPause } from "./pause-flow";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const LISTING_ID = "01JG000000000000000000000L";
const VALUES = { reasonGroup: "OWNER_DEFERRAL", note: "  Chủ nhà hẹn tuần sau.\r\n" };

const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

async function outcomeOf(result: ApiResult<ListingStateChange>, values = VALUES) {
  const pause = vi.fn(async () => result);
  const outcome = await runPause({ pause }, { listingId: LISTING_ID, values, dataVersion: 7 });
  return { outcome, pause };
}

/** A sentence outcome as its text, so the test reads what the user reads. */
function said(outcome: Awaited<ReturnType<typeof runPause>>) {
  expect(outcome.kind).toBe("sentence");
  if (outcome.kind !== "sentence") return null;
  return { sentence: t(outcome.sentenceKey), reread: outcome.reread, keepValues: outcome.keepValues };
}

describe("pause flow (listing-publish E06-S8, spec sections 4.1 and 6, SU-2)", () => {
  it("pauseFlow_200_doneOneRequest: one request with the data version, the group and the note as typed; a 200 is done, no revision put live", async () => {
    const { outcome, pause } = await outcomeOf({
      ok: true,
      status: 200,
      replayed: false,
      data: { listingId: LISTING_ID, state: "PAUSED", dataVersion: 8, wentLiveRevisionNo: null },
    });
    expect(outcome).toEqual({ kind: "done", wentLiveRevisionNo: null });
    expect(pause).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "OWNER_DEFERRAL", note: "  Chủ nhà hẹn tuần sau.\r\n" });
  });

  it("pauseFlow_invalidValues_fieldsNoRequest: no group, a takedown group or a blank note are the fields' problems and nothing is sent", async () => {
    for (const [values, fieldErrors] of [
      [{ reasonGroup: "", note: "x" }, { reasonGroup: "reasonGroup" }],
      [{ reasonGroup: "SUSPECTED_FRAUD", note: "x" }, { reasonGroup: "reasonGroup" }],
      [{ reasonGroup: "OTHER", note: " \n " }, { note: "noteRequired" }],
      [{ reasonGroup: "OTHER", note: "a".repeat(1001) }, { note: "noteTooLong" }],
    ] as const) {
      const { outcome, pause } = await outcomeOf(http(500, "INTERNAL_ERROR"), values);
      expect(outcome).toEqual({ kind: "fields", fieldErrors });
      expect(pause).not.toHaveBeenCalled();
    }
  });

  it("pauseFlow_400Entries_fields: a 400 whose entries name the group or the note is that field's problem", async () => {
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["note"]))).outcome).toEqual({ kind: "fields", fieldErrors: { note: "note" } });
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["reasonGroup"]))).outcome).toEqual({
      kind: "fields",
      fieldErrors: { reasonGroup: "reasonGroup" },
    });
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["reasonGroup", "note"]))).outcome).toEqual({
      kind: "fields",
      fieldErrors: { reasonGroup: "reasonGroup", note: "note" },
    });
  });

  it("pauseFlow_refusals_sentences: each other answer of spec section 6 reads its sentence, re-read and kept values", async () => {
    const rows: [ApiResult<ListingStateChange>, { sentence: string; reread: boolean; keepValues: boolean }][] = [
      [http(400, "VALIDATION_FAILED", ["dataVersion"]), { sentence: "The listing changed meanwhile. Check it and send again.", reread: true, keepValues: true }],
      [http(403, "FORBIDDEN"), { sentence: "You may not do this.", reread: false, keepValues: false }],
      [http(404, "NOT_FOUND"), { sentence: "This listing is no longer available to you.", reread: true, keepValues: false }],
      [http(409, "CONCURRENT_MODIFICATION"), { sentence: "The listing changed meanwhile. Check it and send again.", reread: true, keepValues: true }],
      [http(409, "LISTING_STATE_CONFLICT"), { sentence: "This no longer applies to the listing's state.", reread: true, keepValues: false }],
      [http(409, "LISTING_ARCHIVED"), { sentence: "This listing is archived.", reread: false, keepValues: false }],
      [http(400, "MALFORMED_REQUEST"), { sentence: "Something went wrong. Try again.", reread: false, keepValues: true }],
    ];
    for (const [result, expected] of rows) {
      const { outcome, pause } = await outcomeOf(result);
      expect(said(outcome)).toEqual(expected);
      expect(pause).toHaveBeenCalledTimes(1);
    }
  });

  it("pauseFlow_unsure_busyOrUnknown: a busy server stored nothing; no answer and any other 5xx leave the outcome unknown, not yet read again (SV-523)", async () => {
    expect((await outcomeOf(http(503, "CHANGE_IN_PROGRESS"))).outcome).toMatchObject({ kind: "busy" });
    for (const result of [http(500, "INTERNAL_ERROR"), http(503, "SERVICE_UNAVAILABLE"), { ok: false, kind: "network" }] as ApiResult<ListingStateChange>[]) {
      expect((await outcomeOf(result)).outcome).toEqual({ kind: "unknown", read: false });
    }
  });

  it("pauseFlow_session_silent: a session answer shows nothing; the session screens answer", async () => {
    expect((await outcomeOf({ ok: false, kind: "signed-out" })).outcome).toEqual({ kind: "silent" });
    expect((await outcomeOf({ ok: false, kind: "unavailable", retryAfterSeconds: 30 })).outcome).toEqual({ kind: "silent" });
  });
});
