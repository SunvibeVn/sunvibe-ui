import { describe, expect, it } from "vitest";

import { fieldErrorsOf } from "../lib/form-state";

import {
  PAUSE_REASON_GROUPS,
  pauseReasonSchema,
  STOP_NOTE_EDGE_UNITS,
  STOP_NOTE_MAX_CODE_POINTS,
  TAKEDOWN_REASON_GROUPS,
  takedownReasonSchema,
} from "./stop-reason.schema";

/** 1,000 astral code points: 2,000 UTF-16 units (Review Focus 4). */
const THOUSAND_ASTRAL = "😀".repeat(1000);
/** White space the server trims besides ASCII (Java's isSpaceChar): no-break, ideographic, line separator. */
const NO_BREAK_SPACE = String.fromCharCode(0x00a0);
const IDEOGRAPHIC_SPACE = String.fromCharCode(0x3000);
const LINE_SEPARATOR = String.fromCharCode(0x2028);

/** The problem of each field the schema refuses, or {} when it accepts the values. */
function problems(schema: typeof pauseReasonSchema | typeof takedownReasonSchema, values: { reasonGroup: string; note: string }) {
  const result = schema.safeParse(values);
  return result.success ? {} : fieldErrorsOf(result.error);
}

describe("stop reason schemas (listing-publish E06-S8, spec section 6, E06S8-D3, E06S8-P5, SU-2)", () => {
  it("stopReasonSchema_constants_theServerBounds: 4,000 UTF-16 units at the edge, 1,000 code points stored, and the two closed lists of the contract", () => {
    expect(STOP_NOTE_EDGE_UNITS).toBe(4000);
    expect(STOP_NOTE_MAX_CODE_POINTS).toBe(1000);
    expect(PAUSE_REASON_GROUPS).toEqual(["OWNER_DEFERRAL", "CONTENT_EDIT", "OTHER"]);
    expect(TAKEDOWN_REASON_GROUPS).toEqual(["SUSPECTED_FRAUD", "COMPLAINT", "SERIOUS_DATA_ERROR", "OWNER_URGENT_REPORT"]);
  });

  it("stopReasonSchema_groupOfItsListAndNote_accepted: each group of its own list with a note of 1 code point and of 1,000 astral code points", () => {
    for (const reasonGroup of PAUSE_REASON_GROUPS) {
      expect(problems(pauseReasonSchema, { reasonGroup, note: "x" })).toEqual({});
      expect(problems(pauseReasonSchema, { reasonGroup, note: THOUSAND_ASTRAL })).toEqual({});
    }
    for (const reasonGroup of TAKEDOWN_REASON_GROUPS) {
      expect(problems(takedownReasonSchema, { reasonGroup, note: "x" })).toEqual({});
      expect(problems(takedownReasonSchema, { reasonGroup, note: THOUSAND_ASTRAL })).toEqual({});
    }
    // Spaces and line ends around the text do not count: the server trims them (E06S8-P5).
    expect(problems(pauseReasonSchema, { reasonGroup: "OTHER", note: `  ${"a".repeat(1000)}\r\n` })).toEqual({});
  });

  it("stopReasonSchema_noGroupOrOtherList_reasonGroupField: no group, and a group of the other command's list, are the problem of the reason", () => {
    expect(problems(pauseReasonSchema, { reasonGroup: "", note: "x" })).toEqual({ reasonGroup: "reasonGroup" });
    expect(problems(pauseReasonSchema, { reasonGroup: "SUSPECTED_FRAUD", note: "x" })).toEqual({ reasonGroup: "reasonGroup" });
    expect(problems(takedownReasonSchema, { reasonGroup: "", note: "x" })).toEqual({ reasonGroup: "reasonGroup" });
    expect(problems(takedownReasonSchema, { reasonGroup: "OWNER_DEFERRAL", note: "x" })).toEqual({ reasonGroup: "reasonGroup" });
  });

  it("stopReasonSchema_blankNote_noteRequired: an empty note, and one of white space only of every kind the server trims (no-break and ideographic spaces too), is the missing note", () => {
    for (const note of ["", "   ", " \n\r\n\t ", NO_BREAK_SPACE, `${IDEOGRAPHIC_SPACE} `, `${LINE_SEPARATOR}${NO_BREAK_SPACE}`]) {
      expect(problems(pauseReasonSchema, { reasonGroup: "OTHER", note })).toEqual({ note: "noteRequired" });
      expect(problems(takedownReasonSchema, { reasonGroup: "COMPLAINT", note })).toEqual({ note: "noteRequired" });
    }
  });

  it("stopReasonSchema_longNote_noteTooLong: 1,001 code points after normalizing, and 4,001 UTF-16 units before it even when fewer remain, are too long", () => {
    for (const note of ["a".repeat(1001), "😀".repeat(1001), `${" ".repeat(3001)}${"a".repeat(1000)}`]) {
      expect(problems(pauseReasonSchema, { reasonGroup: "OTHER", note })).toEqual({ note: "noteTooLong" });
      expect(problems(takedownReasonSchema, { reasonGroup: "COMPLAINT", note })).toEqual({ note: "noteTooLong" });
    }
  });

  it("stopReasonSchema_bothWrong_eachOnItsField: a missing group and a missing note are each on their own field", () => {
    expect(problems(pauseReasonSchema, { reasonGroup: "", note: "" })).toEqual({ reasonGroup: "reasonGroup", note: "noteRequired" });
  });
});
