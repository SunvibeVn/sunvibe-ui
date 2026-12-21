import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fieldErrorsOf } from "../lib/form-state";
import type { PhotoFormValues } from "../lib/photo-form";

import { photoUploadSchema } from "./photo-upload.schema";

const VALID: PhotoFormValues = {
  file: new File([new Uint8Array(4)], "phong-khach.jpg", { type: "image/jpeg" }),
  photographerId: "01JS000000000000000000000S",
  capturedOn: "2026-12-21",
  spaceLabel: "LIVING_ROOM",
  caption: "  Phòng khách ",
  takenAtUnit: true,
  unitUnoccupied: true,
  takenWhilePermitted: true,
};

const problems = (patch: Partial<PhotoFormValues>) => {
  const result = photoUploadSchema.safeParse({ ...VALID, ...patch });
  return result.success ? {} : fieldErrorsOf(result.error);
};

describe("photoUploadSchema (listing-publish E06-S11, spec section 6)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-21T05:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("photoUploadSchema_validValues_parsed: the picked file itself, the caption as the server stores it, a blank one as none", () => {
    const parsed = photoUploadSchema.parse(VALID);
    expect(parsed).toStrictEqual({ ...VALID, caption: "Phòng khách" });
    expect(parsed.file).toBe(VALID.file);
    expect(photoUploadSchema.parse({ ...VALID, caption: "   " }).caption).toBeNull();
  });

  it("photoUploadSchema_eachField_itsIssue: each field's problem sits under that field, and every problem shows at once", () => {
    const tooLarge = new File([new Uint8Array(20 * 1024 * 1024 + 1)], "lon.jpg");
    const cases: [Partial<PhotoFormValues>, Record<string, string>][] = [
      [{ file: null }, { file: "fileRequired" }],
      [{ file: tooLarge }, { file: "fileTooLarge" }],
      [{ photographerId: "" }, { photographerId: "photographerRequired" }],
      [{ capturedOn: "" }, { capturedOn: "capturedOnRequired" }],
      [{ capturedOn: "2026-12-22" }, { capturedOn: "capturedOnInFuture" }],
      [{ capturedOn: "2026-10-21" }, { capturedOn: "capturedOnTooEarly" }],
      [{ spaceLabel: "" }, { spaceLabel: "spaceRequired" }],
      [{ caption: "a".repeat(101) }, { caption: "captionTooLong" }],
      [{ caption: "a\nb" }, { caption: "captionLines" }],
      [{ takenAtUnit: false }, { takenAtUnit: "statementsRequired" }],
      [{ unitUnoccupied: false }, { unitUnoccupied: "statementsRequired" }],
      [{ takenWhilePermitted: false }, { takenWhilePermitted: "statementsRequired" }],
    ];
    expect(cases.map(([patch]) => problems(patch))).toEqual(cases.map(([, expected]) => expected));
    expect(problems({ file: null, photographerId: "", capturedOn: "", spaceLabel: "", caption: "a\nb", takenAtUnit: false })).toEqual({
      file: "fileRequired",
      photographerId: "photographerRequired",
      capturedOn: "capturedOnRequired",
      spaceLabel: "spaceRequired",
      caption: "captionLines",
      takenAtUnit: "statementsRequired",
    });
  });

  it("photoUploadSchema_captionCharacters_itsIssue: a control or format character sits under the caption alone, and stops the form (listing-publish E06-S12, SV-389 item 1)", () => {
    const zeroWidthSpace = String.fromCodePoint(0x200b);
    expect(problems({ caption: `Phòng${zeroWidthSpace}khách` })).toEqual({ caption: "captionCharacters" });
  });
});
