import { describe, expect, it } from "vitest";

import { type ArchiveValues, EMPTY_ARCHIVE } from "../lib/archive-form";

import { archiveSchema } from "./archive.schema";

const VALUES: ArchiveValues = { reasonGroup: "OTHER", note: "" };

/** The fields the schema refuses, by the first segment of each issue's path, with each issue's problem code. */
function problems(values: ArchiveValues): Record<string, string> {
  const result = archiveSchema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
}

const NO_BREAK_SPACE = String.fromCharCode(0x00a0);
const BELL = String.fromCharCode(0x0007);
const TAB = String.fromCharCode(0x0009);
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

describe("archive schema (listing-publish E06-S9, US-9 AC-2, E06S9-D3, E06S9-P5, SU-2)", () => {
  it("archiveSchema_group_oneOfTheFourPersonGroups: a group is required, among the four a person gives; the system's AGREEMENT_ENDED is refused", () => {
    expect(problems(EMPTY_ARCHIVE)).toEqual({ reasonGroup: "reasonGroup" });
    expect(problems({ ...VALUES, reasonGroup: "AGREEMENT_ENDED" })).toEqual({ reasonGroup: "reasonGroup" });
    expect(problems({ ...VALUES, reasonGroup: "SOLD" })).toEqual({ reasonGroup: "reasonGroup" });
    for (const reasonGroup of ["UNIT_LET", "CREATED_IN_ERROR", "ADVERTISING_ENDED", "OTHER"]) expect(problems({ ...VALUES, reasonGroup })).toEqual({});
  });

  it("archiveSchema_note_optionalAndBoundedAsTheServer: no note and a blank note pass; 1,000 code points after normalization pass and 1,001 fail; over 4,000 UTF-16 units fails before", () => {
    expect(problems(VALUES)).toEqual({});
    expect(problems({ ...VALUES, note: `  ${NO_BREAK_SPACE}\r\n ` })).toEqual({});
    const emoji = "😀";
    expect(problems({ ...VALUES, note: emoji.repeat(1000) })).toEqual({});
    expect(problems({ ...VALUES, note: emoji.repeat(1001) })).toEqual({ note: "noteTooLong" });
    expect(problems({ ...VALUES, note: `${" ".repeat(3001)}${"a".repeat(1000)}` })).toEqual({ note: "noteTooLong" });
    expect(problems({ ...VALUES, note: `${" ".repeat(3000)}${"a".repeat(1000)}` })).toEqual({});
    expect(problems({ ...VALUES, note: `${"a".repeat(998)}\r\nb` })).toEqual({});
  });

  it("archiveSchema_note_noControlOrFormatButLineFeed: a control or format character other than a line feed is refused; line feeds pass", () => {
    expect(problems({ ...VALUES, note: `Nhập hai lần.${BELL}` })).toEqual({ note: "note" });
    expect(problems({ ...VALUES, note: `Nhập${TAB}hai lần.` })).toEqual({ note: "note" });
    expect(problems({ ...VALUES, note: `Nhập${ZERO_WIDTH_SPACE}hai lần.` })).toEqual({ note: "note" });
    expect(problems({ ...VALUES, note: "Nhập hai lần.\nĐã kiểm tra." })).toEqual({});
  });
});
