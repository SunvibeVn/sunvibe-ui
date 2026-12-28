import { describe, expect, it } from "vitest";

import type { CheckNumber, PaperCheckContext } from "../types";

import {
  acceptanceBody,
  acceptanceProblems,
  type AcceptanceValues,
  cancellationBody,
  EMPTY_ACCEPTANCE,
  EMPTY_REFUSAL,
  leadPhoneServes,
  missingParts,
  refusalBody,
  refusalProblems,
  refusalReasons,
  SCRIPT_VERSION,
} from "./paper-check-form";

const CONTEXT: PaperCheckContext = {
  proofId: "PR1",
  version: 4,
  landlordVersion: 2,
  questionVersion: SCRIPT_VERSION,
  leadPhoneUsable: true,
  sameAsLeadPhone: false,
  phoneDiffers: false,
  countingRefusalUsed: false,
};
const CALL: AcceptanceValues = {
  method: "CALL",
  contactedAt: "2026-12-26T09:05",
  leadSentBy: "LANDLORD",
  numbers: ["LEAD_PHONE", "LANDLORD_PHONE"],
  nameMatchesPaper: true,
  basis: " Said the flat is hers. ",
};
const NOW = Date.parse("2026-12-26T03:00:00Z");

describe("what an acceptance needs (paper owner 4.4)", () => {
  it("missingParts_call_needsBothNumbers", () => {
    // The table of PaperCheckPolicy: who sent the lead, whether its phone may count, whether it is the record's phone.
    type Row = [CheckNumber[], AcceptanceValues["leadSentBy"], Partial<PaperCheckContext>, string[]];
    const rows: Row[] = [
      [[], "LANDLORD", {}, ["independentNumber", "landlordNumber"]],
      [["LEAD_PHONE"], "LANDLORD", {}, ["landlordNumber"]],
      [["LEAD_PHONE"], "LANDLORD", { sameAsLeadPhone: true }, []],
      [["LEAD_PHONE", "LANDLORD_PHONE"], "LANDLORD", {}, []],
      [["LANDLORD_PHONE"], "LANDLORD", {}, ["independentNumber"]],
      [["LANDLORD_PHONE"], "LANDLORD", { sameAsLeadPhone: true }, ["independentNumber"]],
      [["ORIGINAL_DOCUMENT_PHONE"], "OTHER_NOT_STAFF", {}, ["landlordNumber"]],
      [["ORIGINAL_DOCUMENT_PHONE", "LANDLORD_PHONE"], "STAFF", {}, []],
    ];
    for (const [numbers, leadSentBy, change, missing] of rows) {
      expect([numbers, leadSentBy, change, missingParts({ ...CALL, numbers, leadSentBy }, { ...CONTEXT, ...change })]).toEqual([numbers, leadSentBy, change, missing]);
    }
  });

  it("missingParts_leadPhoneOfStaffOrUnknown_neverServes", () => {
    const both = { ...CALL, numbers: ["LEAD_PHONE", "LANDLORD_PHONE"] as const };
    for (const leadSentBy of ["OTHER_NOT_STAFF", "STAFF", ""] as const) {
      expect([leadSentBy, leadPhoneServes({ ...both, leadSentBy }, CONTEXT)]).toEqual([leadSentBy, false]);
      expect(missingParts({ ...both, leadSentBy }, CONTEXT)).toContain("independentNumber");
    }
    for (const leadPhoneUsable of [false, undefined]) {
      expect(missingParts(both, { ...CONTEXT, leadPhoneUsable, sameAsLeadPhone: true })).toEqual(["independentNumber"]);
    }
  });

  it("missingParts_meeting_needsNoNumber", () => {
    expect(missingParts({ ...CALL, method: "IN_PERSON", numbers: [] }, CONTEXT)).toEqual([]);
  });

  it("missingParts_nothingGiven_namesEveryPart", () => {
    expect(missingParts(EMPTY_ACCEPTANCE, CONTEXT)).toEqual(["method", "contactedAt", "leadSentBy", "nameMatchesPaper", "basis"]);
    expect(missingParts({ ...CALL, basis: "  ", nameMatchesPaper: false, contactedAt: "" }, CONTEXT)).toEqual(["contactedAt", "nameMatchesPaper", "basis"]);
  });

  it("acceptanceProblems_timeInTheFuture_isRefused", () => {
    // 10:00 in Vietnam is now; whatever the evidence says about its own time, an earlier call is the server's to judge.
    expect(acceptanceProblems({ ...CALL, contactedAt: "2026-12-26T10:00" }, NOW)).toEqual({});
    expect(acceptanceProblems({ ...CALL, contactedAt: "2020-01-01T08:00" }, NOW)).toEqual({});
    expect(acceptanceProblems({ ...CALL, contactedAt: "2026-12-26T10:01" }, NOW)).toEqual({ contactedAt: "future" });
    for (const contactedAt of ["", "2026-02-30T10:00", "1999-12-31T10:00", "soon"]) {
      expect([contactedAt, acceptanceProblems({ ...CALL, contactedAt }, NOW)]).toEqual([contactedAt, { contactedAt: "invalid" }]);
    }
  });

  it("acceptanceProblems_basis_holdsNoPhone", () => {
    expect(acceptanceProblems({ ...CALL, basis: "Called 0905 123 456" }, NOW)).toEqual({ basis: "phone" });
    expect(acceptanceProblems({ ...CALL, basis: "a".repeat(2001) }, NOW)).toEqual({ basis: "tooLong" });
    expect(acceptanceProblems({ ...CALL, basis: " " }, NOW)).toEqual({ basis: "required" });
  });
});

describe("the bodies of the checker's commands", () => {
  it("acceptanceBody_call_sendsVietnamTimeVersionsAndQuestions", () => {
    expect(acceptanceBody(CALL, CONTEXT)).toEqual({
      proofId: "PR1",
      expectedVersion: 4,
      landlordVersion: 2,
      questionVersion: "landlord-check-2026-12",
      method: "CALL",
      contactedAt: "2026-12-26T02:05:00.000Z",
      leadSentBy: "LANDLORD",
      numbersUsed: ["LEAD_PHONE", "LANDLORD_PHONE"],
      nameMatchesPaper: true,
      basis: "Said the flat is hers.",
    });
  });

  it("acceptanceBody_leadPhoneThatDoesNotCount_isNotClaimed", () => {
    const values: AcceptanceValues = { ...CALL, leadSentBy: "STAFF", numbers: ["ORIGINAL_DOCUMENT_PHONE", "LEAD_PHONE", "LANDLORD_PHONE"] };
    expect(acceptanceBody(values, CONTEXT).numbersUsed).toEqual(["LANDLORD_PHONE", "ORIGINAL_DOCUMENT_PHONE"]);
  });

  it("acceptanceBody_meeting_leavesNumbersOut", () => {
    expect(acceptanceBody({ ...CALL, method: "IN_PERSON" }, CONTEXT)).not.toHaveProperty("numbersUsed");
  });

  it("refusalReasons_countingRefusalUsed_leavesThree", () => {
    const differs = { ...CONTEXT, phoneDiffers: true };
    expect(refusalReasons(differs)).toEqual(["DOCUMENT_MISMATCH", "LANDLORD_DENIED", "OTHER_PERSON", "OTHER", "DOCUMENT_MISSING", "OUT_OF_SCOPE", "PHONE_OUTDATED"]);
    expect(refusalReasons({ ...differs, countingRefusalUsed: true })).toEqual(["DOCUMENT_MISSING", "OUT_OF_SCOPE", "PHONE_OUTDATED"]);
  });

  it("refusalReasons_sameNumber_hasNoOutdatedPhone", () => {
    expect(refusalReasons(CONTEXT)).toEqual(["DOCUMENT_MISMATCH", "LANDLORD_DENIED", "OTHER_PERSON", "OTHER", "DOCUMENT_MISSING", "OUT_OF_SCOPE"]);
    expect(refusalReasons({ ...CONTEXT, countingRefusalUsed: true })).toEqual(["DOCUMENT_MISSING", "OUT_OF_SCOPE"]);
  });

  it("refusalReasons_boundEvidence_hasNoOutdatedPhone", () => {
    const bound = { ...CONTEXT, phoneDiffers: true, boundByAnswer: true };
    expect(refusalReasons(bound)).toEqual(["DOCUMENT_MISMATCH", "LANDLORD_DENIED", "OTHER_PERSON", "OTHER", "DOCUMENT_MISSING", "OUT_OF_SCOPE"]);
    // Chosen before the evidence was read again.
    expect(refusalProblems({ reason: "PHONE_OUTDATED", leadSentBy: "NOT_ASKED", basis: "New number" }, bound)).toEqual({ reason: "required" });
    expect(refusalReasons({ ...bound, boundByAnswer: false })).toContain("PHONE_OUTDATED");
  });

  it("refusalProblems_everyPart_isNeeded", () => {
    expect(refusalProblems(EMPTY_REFUSAL, CONTEXT)).toEqual({ reason: "required", leadSentBy: "required", basis: "required" });
    const full = { reason: "OTHER", leadSentBy: "NOT_ASKED", basis: "No file" } as const;
    expect(refusalProblems(full, CONTEXT)).toEqual({});
    // A reason chosen before the evidence was read again, and no longer offered.
    expect(refusalProblems(full, { ...CONTEXT, countingRefusalUsed: true })).toEqual({ reason: "required" });
  });

  it("refusalBody_andCancellation_sendWhatTheContextNamed", () => {
    expect(refusalBody({ reason: "DOCUMENT_MISSING", leadSentBy: "NOT_ASKED", basis: " No file " }, CONTEXT)).toEqual({
      proofId: "PR1",
      expectedVersion: 4,
      reason: "DOCUMENT_MISSING",
      leadSentBy: "NOT_ASKED",
      basis: "No file",
    });
    expect(cancellationBody(" Another person ", CONTEXT)).toEqual({ proofId: "PR1", expectedVersion: 4, landlordVersion: 2, basis: "Another person" });
  });
});
