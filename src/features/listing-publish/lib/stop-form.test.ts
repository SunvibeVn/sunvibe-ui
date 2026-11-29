import { describe, expect, it } from "vitest";

import { EMPTY_STOP_REASON, noteCount, stopRequestBody } from "./stop-form";

const NO_BREAK_SPACE = String.fromCharCode(0x00a0);
const COMBINING_ACUTE = String.fromCharCode(0x0301);

describe("stop reason form (listing-publish E06-S8, spec section 6, SU-2)", () => {
  it("stopForm_empty_noGroupNoNote: the dialog starts with no reason chosen and no note", () => {
    expect(EMPTY_STOP_REASON).toEqual({ reasonGroup: "", note: "" });
  });

  it("stopForm_noteCount_codePointsAsStored: the counter counts code points of the note as the server stores it (NFC, line ends as LF, trimmed); 1,000 emoji are 1,000", () => {
    expect(noteCount("")).toBe(0);
    expect(noteCount(` \r\n${NO_BREAK_SPACE}`)).toBe(0);
    expect(noteCount("😀".repeat(1000))).toBe(1000);
    expect(noteCount("  a\r\nb  ")).toBe(3);
    // "e" with a combining acute accent is one code point once composed (NFC).
    expect(noteCount(`e${COMBINING_ACUTE}`)).toBe(1);
  });

  it("stopForm_requestBody_versionGroupAndTypedNote: the body carries the data version, the group and the note as typed (the server normalizes it)", () => {
    expect(stopRequestBody({ reasonGroup: "OWNER_DEFERRAL", note: "  Chủ nhà hẹn tuần sau.\r\n" }, 7)).toEqual({
      dataVersion: 7,
      reasonGroup: "OWNER_DEFERRAL",
      note: "  Chủ nhà hẹn tuần sau.\r\n",
    });
    expect(stopRequestBody({ reasonGroup: "SUSPECTED_FRAUD", note: "x" }, 0)).toEqual({ dataVersion: 0, reasonGroup: "SUSPECTED_FRAUD", note: "x" });
  });
});
