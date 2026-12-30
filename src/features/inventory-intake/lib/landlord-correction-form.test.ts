import { describe, expect, it } from "vitest";

import type { IntakeBlock, IntakeLandlord, PaperOwnerState } from "../types";

import { correctionBody, correctionDiffers, correctionProblems, correctionView, shownPaper } from "./landlord-correction-form";

const LANDLORD: IntakeLandlord = {
  fullName: "Trần Thị Bình",
  phone: "+84905123456",
  documentType: "SALE_CONTRACT",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
  managed: { proofId: "PR1", landlordVersion: 4 },
};
const TODAY = "2026-12-28";
const row = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}): IntakeBlock => ({
  status: "OWNER_CONFIRMED",
  version: 7,
  ownerPath: "PAPER",
  gate: { ready: true },
  paperOwner: { state },
  ...change,
});

describe("a correction of accepted evidence (paper owner 4.4, BR-29, PL-14)", () => {
  it("correctionBody_hasNoPhone", () => {
    expect(correctionBody({ fullName: " Nguyễn Thị Sửa ", fileReference: " HS-2026-00034 " }, LANDLORD, row("CHECKED"))).toEqual({
      proofId: "PR1",
      landlordVersion: 4,
      expectedVersion: 7,
      fullName: "Nguyễn Thị Sửa",
      documentType: "SALE_CONTRACT",
      documentDate: "2019-05-20",
      fileReference: "HS-2026-00034",
    });
  });

  it("correctionProblems_values_rulesOfTheEvidence", () => {
    expect(correctionProblems({}, LANDLORD, TODAY)).toEqual({});
    expect(correctionProblems({ fullName: "B2", documentType: "", documentDate: "2026-12-29", fileReference: "HS-1" }, LANDLORD, TODAY)).toEqual({
      fullName: "nameDigits",
      documentType: "required",
      documentDate: "tooLate",
      fileReference: "reference",
    });
  });

  it("correctionDiffers_sameValues_isNoCorrection", () => {
    expect(shownPaper(LANDLORD)).toEqual({ fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference: "HS-2026-00012" });
    expect(correctionDiffers({}, LANDLORD)).toBe(false);
    expect(correctionDiffers({ fullName: " Trần Thị Bình ", fileReference: "HS-2026-00012 " }, LANDLORD)).toBe(false);
    for (const change of [{ fullName: "Trần Bình" }, { documentType: "TITLE_CERTIFICATE" }, { documentDate: "2019-05-21" }, { fileReference: "HS-2026-00013" }] as const) {
      expect([change, correctionDiffers(change, LANDLORD)]).toEqual([change, true]);
    }
  });

  it("correctionView_state_saysWhatIsOffered", () => {
    const states: [PaperOwnerState, string][] = [
      ["CHECKED", "form"],
      ["RECHECK_REQUIRED", "form"],
      ["PROPERTY_PAUSED", "form"],
      ["NONE", "none"],
      ["REFUSED", "none"],
      ["CHECK_REQUIRED", "none"],
      ["WITHDRAWN", "none"],
      ["STOPPED", "none"],
      ["CASE_ANSWERED", "none"],
    ];
    for (const [state, view] of states) {
      expect([state, correctionView(row(state), LANDLORD)]).toEqual([state, view]);
      expect([state, correctionView(row(state, { status: "COMPLETED" }), LANDLORD)]).toEqual([state, view]);
    }
    expect(correctionView(row("CHECKED"), { ...LANDLORD, phone: null })).toBe("noPhone");
    expect(correctionView(row("CHECKED", { gate: { ready: false } }), LANDLORD)).toBe("none");
    expect(correctionView(row("CHECKED", { ownerPath: "ACCOUNT" }), LANDLORD)).toBe("none");
    expect(correctionView(row("CHECKED"), { ...LANDLORD, managed: null })).toBe("none");
    // The result keeps its evidence while a newer selection is open (P6-D21); evidence that ended is no longer its.
    const open = { status: "DRAFT" as const, earlierResult: { propertyCode: "TD1" }, readiness: { state: "USABLE" as const, reasons: [] } };
    expect(correctionView(row("NONE", open), LANDLORD)).toBe("behindResult");
    // The newer selection had accepted evidence of its own: the record on screen is of that one, not of the result.
    for (const ended of ["CASE_ANSWERED", "WITHDRAWN", "STOPPED"] as const) expect([ended, correctionView(row(ended, open), LANDLORD)]).toEqual([ended, "none"]);
    expect(correctionView(row("CHECKED", open), LANDLORD)).toBe("form");
    expect(correctionView(row("NONE", { ...open, readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] } }), LANDLORD)).toBe("none");
  });
});
