import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStops, ListingStopsPause, ListingStopsTakedown } from "../types";

import { notEligibleKey, pauseReasonKey, returnStateKey, stopAnswer, stopErrorKey, takedownReasonKey } from "./stop-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const PAUSE_REASONS: ListingStopsPause["reasonGroup"][] = ["OWNER_DEFERRAL", "CONTENT_EDIT", "OTHER"];
const TAKEDOWN_REASONS: ListingStopsTakedown["reasonGroup"][] = ["SUSPECTED_FRAUD", "COMPLAINT", "SERIOUS_DATA_ERROR", "OWNER_URGENT_REPORT"];
const RETURN_STATES: ListingStopsTakedown["stateBefore"][] = ["UNPUBLISHED", "PUBLISHED", "PAUSED"];
const NOT_ELIGIBLE: ListingStops["reinstateNotEligibleReasons"] = ["NOT_A_REVIEWER", "AUTHOR", "ASSIGNED_SALE"];
const UNKNOWN = ["NEW_CODE", "other", "", "toString", "__proto__"];

/** The four state labels the E2E tests find the header's state by (E06S8-D14): no stop text may equal one. */
const STATE_LABELS = ["Unpublished", "Published", "Paused", "Urgently unpublished"];

/** The text at a dotted path below `ListingPublish`, or undefined when there is none. */
function textAt(key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, part)) return undefined;
    return (node as Record<string, unknown>)[part];
  }, en.ListingPublish);
}

/** Every leaf string of a message tree. */
function leaves(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (typeof node !== "object" || node === null) return [];
  return Object.values(node).flatMap(leaves);
}

const refusal = (status: number, code: string, fields: string[] = []): Exclude<ApiResult<unknown>, { ok: true }> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

describe("stop texts (listing-publish E06-S8, spec section 6, E06S8-D14, SU-4)", () => {
  it("stopText_everyCode_itsKeyInEnJson: each pause and takedown group, return state and reason not to reinstate has its own key, and every key has its text, worded as spec section 6 says", () => {
    expect(PAUSE_REASONS.map(pauseReasonKey)).toEqual(PAUSE_REASONS.map((code) => `stops.pauseReasons.${code}`));
    expect(TAKEDOWN_REASONS.map(takedownReasonKey)).toEqual(TAKEDOWN_REASONS.map((code) => `stops.takedownReasons.${code}`));
    expect(RETURN_STATES.map(returnStateKey)).toEqual(RETURN_STATES.map((code) => `stops.returnTo.${code}`));
    expect(NOT_ELIGIBLE.map(notEligibleKey)).toEqual(NOT_ELIGIBLE.map((code) => `stops.notEligibleReasons.${code}`));

    const keys = [...PAUSE_REASONS.map(pauseReasonKey), ...TAKEDOWN_REASONS.map(takedownReasonKey), ...RETURN_STATES.map(returnStateKey), ...NOT_ELIGIBLE.map(notEligibleKey)];
    expect(keys.filter((key) => typeof textAt(key) !== "string")).toEqual([]);

    expect(PAUSE_REASONS.map((code) => t(pauseReasonKey(code)))).toEqual(["The owner asked to wait", "Content or photos are being changed", "Other"]);
    expect(TAKEDOWN_REASONS.map((code) => t(takedownReasonKey(code)))).toEqual([
      "Suspected fraud",
      "Complaint",
      "Serious data error",
      "Urgent report from the owner",
    ]);
    expect(RETURN_STATES.map((code) => t(returnStateKey(code)))).toEqual([
      "Reinstating returns it to unpublished: it has no live revision.",
      "Reinstating returns it to published: its live revision shows again when every display condition holds.",
      "Reinstating returns it to paused: it stays hidden until someone resumes it.",
    ]);
    expect(NOT_ELIGIBLE.map((code) => t(notEligibleKey(code)))).toEqual([
      "Only a listing reviewer reinstates a listing.",
      "You created or edited its live revision.",
      "You are its assigned Sale.",
    ]);
  });

  it("stopText_unknownCode_unknownKey: a code this UI does not know reads stops.unknown, which has a text, and is never dropped", () => {
    for (const code of UNKNOWN) {
      expect(pauseReasonKey(code)).toBe("stops.unknown");
      expect(takedownReasonKey(code)).toBe("stops.unknown");
      expect(returnStateKey(code)).toBe("stops.unknown");
      expect(notEligibleKey(code)).toBe("stops.unknown");
    }
    // A group of the other command's list is not one of this list's.
    expect(pauseReasonKey("SUSPECTED_FRAUD")).toBe("stops.unknown");
    expect(takedownReasonKey("OWNER_DEFERRAL")).toBe("stops.unknown");
    expect(typeof textAt("stops.unknown")).toBe("string");
  });

  it("stopAnswer_eachRefusal_sentenceRereadKeep: each refusal of spec section 6 reads its sentence, whether the page reads again and whether the dialog keeps the typed values", () => {
    const rows: [Exclude<ApiResult<unknown>, { ok: true }>, string, boolean, boolean][] = [
      [refusal(403, "FORBIDDEN"), "You may not do this.", false, false],
      [refusal(404, "NOT_FOUND"), "This listing is no longer available to you.", true, false],
      [refusal(409, "CONCURRENT_MODIFICATION"), "The listing changed meanwhile. Check it and send again.", true, true],
      [refusal(409, "LISTING_STATE_CONFLICT"), "This no longer applies to the listing's state.", true, false],
      [refusal(409, "LISTING_ARCHIVED"), "This listing is archived.", false, false],
      [refusal(400, "VALIDATION_FAILED", ["dataVersion"]), "The listing changed meanwhile. Check it and send again.", true, true],
      [refusal(400, "MALFORMED_REQUEST"), "Something went wrong. Try again.", false, true],
      [refusal(409, "NEW_CONFLICT"), "Something went wrong. Try again.", false, true],
      [refusal(500, "INTERNAL_ERROR"), "Something went wrong. Try again.", false, true],
      [{ ok: false, kind: "network" }, "Something went wrong. Try again.", false, true],
    ];
    for (const [result, sentence, reread, keepValues] of rows) {
      const answer = stopAnswer(result);
      expect({ sentence: t(answer.sentenceKey), reread: answer.reread, keepValues: answer.keepValues }).toEqual({ sentence, reread, keepValues });
    }
  });

  it("stopErrorKey_eachFieldProblem_itsSentence: the schema's and the server's field problems read their sentences; a code this UI does not know reads 'Something went wrong'", () => {
    expect(["reasonGroup", "noteRequired", "noteTooLong", "note"].map((code) => t(stopErrorKey(code)))).toEqual([
      "Choose a reason.",
      "Write a note.",
      "The note is too long: at most 1,000 characters.",
      "Write a note of at most 1,000 characters, without characters that cannot be stored.",
    ]);
    for (const code of UNKNOWN) expect(stopErrorKey(code)).toBe("stops.answers.failed");
  });

  it("stopText_noStopText_isAStateLabel: no text under stops equals a state label, so the header's state stays the one element of that text (E06S8-D14)", () => {
    const texts = leaves(en.ListingPublish.stops);
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((text) => STATE_LABELS.includes(text.trim()))).toEqual([]);
  });
});
