import { describe, expect, it } from "vitest";

import { EMPTY_REINSTATEMENT, reinstatementRequestBody } from "./reinstatement-form";

describe("reinstatement form (listing-publish E06-S8, spec section 6, SU-3)", () => {
  it("reinstatementForm_empty_noNote: the dialog starts with no note", () => {
    expect(EMPTY_REINSTATEMENT).toEqual({ note: "" });
  });

  it("reinstatementForm_requestBody_versionAndTypedNote: the body carries the data version and the note as typed (the server normalizes it)", () => {
    expect(reinstatementRequestBody({ note: " Đã kiểm tra với chủ nhà.\n" }, 10)).toEqual({ dataVersion: 10, note: " Đã kiểm tra với chủ nhà.\n" });
  });
});
