import { describe, expect, it } from "vitest";

import { photoConsentWithdrawalSchema } from "./photo-consent-withdrawal.schema";

const TODAY = "2026-12-27";

const VALID = { type: "INTERIOR", reportedOn: "2026-12-20", channel: "PHONE_CALL", source: "The owner called the office line." };

/** The fields the schema refuses, each once, in the order it names them; none for values it accepts. */
function refused(patch: Record<string, unknown>): string[] {
  const result = photoConsentWithdrawalSchema(TODAY).safeParse({ ...VALID, ...patch });
  return result.success ? [] : [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
}

describe("photoConsentWithdrawalSchema (brokerage-agreement E05-S9b, US-7 AC-1, spec 4.1, UF-1)", () => {
  it("photoConsentWithdrawalSchema_eachRule_itsField: one of the three types, a real date from 2000-01-01 to today in Vietnam, one of the five channels, and a source that is not blank and at most 500 characters as sent", () => {
    for (const type of ["INTERIOR", "EXTERIOR", "BOTH"]) expect(refused({ type })).toEqual([]);
    for (const type of ["", "OTHER", "interior", undefined]) expect(refused({ type })).toEqual(["type"]);

    for (const reportedOn of ["2000-01-01", TODAY, "2024-02-29"]) expect(refused({ reportedOn })).toEqual([]);
    for (const reportedOn of ["1999-12-31", "2026-12-28", "2026-13-01", "2026-02-30", "2025-02-29", "20-12-2026", "", undefined]) {
      expect(refused({ reportedOn })).toEqual(["reportedOn"]);
    }

    for (const channel of ["PHONE_CALL", "IN_PERSON", "MESSAGE", "EMAIL", "OTHER"]) expect(refused({ channel })).toEqual([]);
    for (const channel of ["", "FAX", undefined]) expect(refused({ channel })).toEqual(["channel"]);

    expect(refused({ source: "a".repeat(500) })).toEqual([]);
    // Counted as the body sends it: line breaks go as one space, and at either end as nothing (SV-326).
    expect(refused({ source: `${"a".repeat(250)}\n\n${"a".repeat(249)}\n` })).toEqual([]);
    for (const source of ["", "   ", "\n \n", "a".repeat(501), ` ${"a".repeat(499)} `, undefined]) {
      expect(refused({ source })).toEqual(["source"]);
    }

    expect(refused({ type: "", reportedOn: "", channel: "", source: "" })).toEqual(["type", "reportedOn", "channel", "source"]);
  });

  it("photoConsentWithdrawalSchema_emojiSource_countedInUtf16Units: the page counts a source as the server does, two units for each of these characters", () => {
    const camera = String.fromCodePoint(0x1f4f7);
    expect(camera).toHaveLength(2);
    expect(refused({ source: camera.repeat(250) })).toEqual([]);
    expect(refused({ source: camera.repeat(251) })).toEqual(["source"]);
  });
});
