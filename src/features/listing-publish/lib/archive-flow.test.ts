import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

import { runArchive } from "./archive-flow";
import type { ArchiveValues } from "./archive-form";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const LISTING_ID = "01JG000000000000000000000L";
const VALUES: ArchiveValues = { reasonGroup: "OTHER", note: "  Nhập hai lần.\r\n" };

const ARCHIVED: ApiResult<ListingStateChange> = {
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, state: "ARCHIVED", dataVersion: 8, wentLiveRevisionNo: null },
};
const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

async function outcomeOf(result: ApiResult<ListingStateChange>, values = VALUES) {
  const archive = vi.fn(async () => result);
  const outcome = await runArchive({ archive }, { listingId: LISTING_ID, values, dataVersion: 7 });
  return { outcome, archive };
}

/** The sentence an outcome says, if any. */
function sentenceOf(outcome: Awaited<ReturnType<typeof runArchive>>): string | null {
  return "sentenceKey" in outcome ? t(outcome.sentenceKey) : null;
}

describe("archive flow (listing-publish E06-S9, US-9 AC-2, spec sections 4.1 and 6, E06S9-D7, D14, SU-3)", () => {
  it("runArchive_200_doneOneRequest: one request with the data version, the group and the note as typed; a 200 is done", async () => {
    const { outcome, archive } = await outcomeOf(ARCHIVED);
    expect(outcome).toEqual({ kind: "done" });
    expect(archive).toHaveBeenCalledTimes(1);
    expect(archive).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "OTHER", note: "  Nhập hai lần.\r\n" });
    // A blank note is sent as none.
    const blank = await outcomeOf(ARCHIVED, { reasonGroup: "UNIT_LET", note: "  " });
    expect(blank.archive).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "UNIT_LET", note: null });
  });

  it("runArchive_schemaRefuses_fieldsNothingSent: no group, or a note over its bound, is each field's problem and nothing is sent", async () => {
    const { outcome, archive } = await outcomeOf(ARCHIVED, { reasonGroup: null, note: "😀".repeat(1001) });
    expect(archive).not.toHaveBeenCalled();
    expect(outcome).toEqual({ kind: "fields", fieldErrors: { reasonGroup: "reasonGroup", note: "noteTooLong" } });
  });

  it("runArchive_400Entries_onTheirFields: the server's entries reasonGroup and note are shown on their fields", async () => {
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["reasonGroup"]))).outcome).toEqual({ kind: "fields", fieldErrors: { reasonGroup: "reasonGroup" } });
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["note"]))).outcome).toEqual({ kind: "fields", fieldErrors: { note: "note" } });
    expect((await outcomeOf(http(400, "VALIDATION_FAILED", ["reasonGroup", "note"]))).outcome).toEqual({
      kind: "fields",
      fieldErrors: { reasonGroup: "reasonGroup", note: "note" },
    });
  });

  it("runArchive_closingRefusals_oneSentenceEachAndReread: 403, 404 and 409 LISTING_ARCHIVED each close the dialog with their own sentence and a re-read", async () => {
    const rows: [ApiResult<ListingStateChange>, string][] = [
      [http(403, "FORBIDDEN"), "You may not do this."],
      [http(404, "NOT_FOUND"), "This listing is no longer available to you."],
      [http(409, "LISTING_ARCHIVED"), "The listing is archived."],
    ];
    const keys = new Set<string>();
    for (const [result, sentence] of rows) {
      const { outcome } = await outcomeOf(result);
      expect(outcome.kind).toBe("sentence");
      expect(sentenceOf(outcome)).toBe(sentence);
      if (outcome.kind === "sentence") keys.add(outcome.sentenceKey);
    }
    expect(keys.size).toBe(3);
  });

  it("runArchive_concurrent_keepValuesRereadSendAgain: 409 CONCURRENT_MODIFICATION (and a 400 on the data version) keeps the values, reads again and asks to send again", async () => {
    for (const result of [http(409, "CONCURRENT_MODIFICATION"), http(400, "VALIDATION_FAILED", ["dataVersion"])]) {
      const { outcome } = await outcomeOf(result);
      expect(outcome).toEqual({ kind: "reread", sentenceKey: "archive.answers.concurrent" });
      expect(sentenceOf(outcome)).toBe("The listing changed meanwhile. Check it and send again.");
    }
  });

  it("runArchive_otherFailures_failedKeepValues: another 409 code and a 400 without an entry the dialog shows keep the values with 'Something went wrong. Try again.'", async () => {
    for (const result of [http(409, "SOMETHING_NEW"), http(400, "MALFORMED_REQUEST")]) {
      const { outcome } = await outcomeOf(result);
      expect(outcome).toEqual({ kind: "failed", sentenceKey: "archive.answers.failed" });
      expect(sentenceOf(outcome)).toBe("Something went wrong. Try again.");
    }
  });

  it("runArchive_unsure_busyOrUnknown: a busy server stored nothing; no answer and any other 5xx leave the outcome unknown, not yet read again (SV-523)", async () => {
    expect((await outcomeOf(http(503, "CHANGE_IN_PROGRESS"))).outcome).toMatchObject({ kind: "busy" });
    for (const result of [http(500, "INTERNAL_ERROR"), http(503, "SERVICE_UNAVAILABLE"), { ok: false, kind: "network" }] as ApiResult<ListingStateChange>[]) {
      expect((await outcomeOf(result)).outcome).toEqual({ kind: "unknown", read: false });
    }
  });

  it("runArchive_session_silent: a session answer shows nothing", async () => {
    for (const result of [{ ok: false, kind: "signed-out" }, { ok: false, kind: "unavailable" }] as ApiResult<ListingStateChange>[]) {
      expect((await outcomeOf(result)).outcome).toEqual({ kind: "silent" });
    }
  });
});
