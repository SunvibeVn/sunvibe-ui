import { describe, expect, it } from "vitest";

import { archiveNoteCount, archiveRequestBody, EMPTY_ARCHIVE } from "./archive-form";

const NO_BREAK_SPACE = String.fromCharCode(0x00a0);

describe("archive form (listing-publish E06-S9, US-9 AC-2, spec section 6, E06S9-D3, SU-2)", () => {
  it("archiveForm_empty_noGroupNoNote: the dialog opens with no group chosen and no note", () => {
    expect(EMPTY_ARCHIVE).toEqual({ reasonGroup: null, note: "" });
  });

  it("archiveForm_requestBody_versionGroupAndNoteOrNull: the body carries the data version, the group and the note as typed, or null when it is blank", () => {
    expect(archiveRequestBody({ reasonGroup: "OTHER", note: "  Nhập hai lần.\r\n" }, 7)).toStrictEqual({
      dataVersion: 7,
      reasonGroup: "OTHER",
      note: "  Nhập hai lần.\r\n",
    });
    expect(archiveRequestBody({ reasonGroup: "UNIT_LET", note: "" }, 7)).toStrictEqual({ dataVersion: 7, reasonGroup: "UNIT_LET", note: null });
    expect(archiveRequestBody({ reasonGroup: "UNIT_LET", note: ` ${NO_BREAK_SPACE}\n ` }, 3)).toStrictEqual({ dataVersion: 3, reasonGroup: "UNIT_LET", note: null });
  });

  it("archiveForm_noteCount_codePointsAsStored: the counter counts code points of the note as stored: NFC, CR LF as one line feed, the ends trimmed", () => {
    expect(archiveNoteCount("")).toBe(0);
    expect(archiveNoteCount("é")).toBe(1);
    expect(archiveNoteCount("😀😀")).toBe(2);
    expect(archiveNoteCount("a\r\nb")).toBe(3);
    expect(archiveNoteCount("  a  \n")).toBe(1);
  });
});
