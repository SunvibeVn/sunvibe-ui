import { describe, expect, it } from "vitest";

import { fieldErrorsOf } from "../lib/form-state";

import { reinstatementSchema } from "./reinstatement.schema";

const NO_BREAK_SPACE = String.fromCharCode(0x00a0);
const IDEOGRAPHIC_SPACE = String.fromCharCode(0x3000);

function problems(note: string) {
  const result = reinstatementSchema.safeParse({ note });
  return result.success ? {} : fieldErrorsOf(result.error);
}

describe("reinstatement schema (listing-publish E06-S8, spec section 6, E06S8-D3, E06S8-P5, SU-3)", () => {
  it("reinstatementSchema_note_accepted: a note of 1 code point and of 1,000 astral code points", () => {
    expect(problems("x")).toEqual({});
    expect(problems("😀".repeat(1000))).toEqual({});
    expect(problems(`\n ${"đ".repeat(1000)} \n`)).toEqual({});
  });

  it("reinstatementSchema_blankNote_noteRequired: an empty note and one of white space only, no-break and ideographic spaces included, is the missing note", () => {
    for (const note of ["", "  ", "\r\n", NO_BREAK_SPACE, `${IDEOGRAPHIC_SPACE} `]) expect(problems(note)).toEqual({ note: "noteRequired" });
  });

  it("reinstatementSchema_longNote_noteTooLong: 1,001 code points, and 4,001 UTF-16 units before normalizing, are too long", () => {
    for (const note of ["a".repeat(1001), "😀".repeat(1001), `${"\n".repeat(3001)}${"a".repeat(1000)}`]) {
      expect(problems(note)).toEqual({ note: "noteTooLong" });
    }
  });
});
