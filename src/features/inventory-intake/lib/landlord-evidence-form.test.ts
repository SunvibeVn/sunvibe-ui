import { describe, expect, it } from "vitest";

import { EMPTY_EVIDENCE, evidenceBody, evidenceProblems, type EvidenceValues } from "./landlord-evidence-form";

const TODAY = "2026-12-26";
const FULL: EvidenceValues = {
  fullName: "Nguyễn Văn An",
  phone: "0905123456",
  documentType: "TITLE_CERTIFICATE",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
};
const problemOf = (field: keyof EvidenceValues, value: string) => evidenceProblems({ ...FULL, [field]: value }, TODAY)[field] ?? null;

describe("evidenceProblems (paper owner 4.2, PA-2, PA-4)", () => {
  it("evidenceProblems_emptyForm_everyFieldRequired", () => {
    expect(evidenceProblems(EMPTY_EVIDENCE, TODAY)).toEqual({
      fullName: "required",
      phone: "required",
      documentType: "required",
      documentDate: "required",
      fileReference: "required",
    });
    expect(evidenceProblems(FULL, TODAY)).toEqual({});
  });

  it("evidenceProblems_name_lengthDigitsAndHiddenCharacters", () => {
    const cases: [string, string | null][] = [
      ["   ", "required"],
      ["A", "nameLength"],
      [" A ", "nameLength"],
      ["An", null],
      ["a".repeat(100), null],
      ["a".repeat(101), "nameLength"],
      // Decomposed letters count as the server counts them: after NFC.
      ["ễ".repeat(100), null],
      ["Nguyễn Văn 1", "nameDigits"],
      ["Nguyễn ٣ An", "nameDigits"],
      ["Nguyễn ① An", "nameDigits"],
      ["Nguyễn\u200bAn", "invalid"],
      ["Nguyễn\u2028An", "invalid"],
      ["Nguyễn\u2029An", "invalid"],
      ["Nguyễn\u0000An", "invalid"],
    ];
    for (const [value, wanted] of cases) expect([value, problemOf("fullName", value)]).toEqual([value, wanted]);
  });

  it("evidenceProblems_phone_theFormsTheServerTakes", () => {
    const taken = ["0905123456", "+84905123456", "+84 905 123 456", "090.512-3456", "(090) 5123456"];
    const refused = ["0005123456", "84905123456", "090512345", "09051234567", "+840905123456", "0905 123 45x"];
    for (const value of taken) expect([value, problemOf("phone", value)]).toEqual([value, null]);
    for (const value of refused) expect([value, problemOf("phone", value)]).toEqual([value, "phone"]);
    expect(problemOf("phone", " ")).toBe("required");
  });

  it("evidenceProblems_date_todayInVietnamIsTheLatest", () => {
    const cases: [string, string | null][] = [
      [TODAY, null],
      ["2026-12-27", "tooLate"],
      ["1900-01-01", null],
      ["1899-12-31", "tooEarly"],
      ["0026-01-01", "tooEarly"],
      ["12026-01-01", "tooLate"],
    ];
    for (const [value, wanted] of cases) expect([value, problemOf("documentDate", value)]).toEqual([value, wanted]);
  });

  it("evidenceProblems_fileReference_exactForm", () => {
    for (const value of ["HS-2026-00012", " HS-2026-00012 "]) expect(problemOf("fileReference", value)).toBeNull();
    for (const value of ["hs-2026-00012", "HS-26-12", "HS-2026-00012 A", "HS-1926-00012", "HS-2026-000123"]) {
      expect([value, problemOf("fileReference", value)]).toEqual([value, "reference"]);
    }
  });
});

describe("evidenceBody", () => {
  it("evidenceBody_trimsAndSendsTheVersion", () => {
    const typed = { ...FULL, fullName: "  Nguyễn Văn An ", phone: " 090 512 3456 ", fileReference: " HS-2026-00012 " };
    expect(evidenceBody(typed, 7)).toEqual({
      fullName: "Nguyễn Văn An",
      phone: "090 512 3456",
      documentType: "TITLE_CERTIFICATE",
      documentDate: "2019-05-20",
      fileReference: "HS-2026-00012",
      expectedVersion: 7,
    });
    expect([evidenceBody(FULL, null).expectedVersion, evidenceBody(FULL, undefined).expectedVersion]).toEqual([null, null]);
  });
});
