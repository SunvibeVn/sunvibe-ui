import { describe, expect, it } from "vitest";

import type { CaseOwner, CaseOwnerAnswer, InventoryCase } from "../types";

import { caseAnswerBody, type CaseAnswerForm, caseAnswerProblems, chosenRow, NEW_CASE_ANSWER } from "./case-owner-answer-form";
import { answerRows } from "./case-owner-answer-model";

const BINH: CaseOwner = { kind: "PAPER", fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" };
const LAN: CaseOwner = { kind: "PAPER", fullName: "Lê Thị Lan", documentType: "TITLE_CERTIFICATE", documentDate: "2015-01-31" };

const due = (proofId: string, owner: CaseOwner, change: Partial<CaseOwnerAnswer> = {}): CaseOwnerAnswer => ({
  proofId,
  answer: null,
  answeredAt: null,
  due: true,
  mayAnswer: true,
  owner,
  otherOwner: null,
  ...change,
});
const caseOf = (otherProofId: string | null, ...ownerAnswers: CaseOwnerAnswer[]): InventoryCase => ({
  caseId: "C1",
  status: "DECIDED",
  outcome: "SAME_ASSET",
  version: 8,
  waitingIntakeId: "I1",
  ownerSides: [
    { intakeId: "I1", proofId: "PR1", answerNeeded: false, owner: BINH },
    { intakeId: otherProofId === null ? null : "I2", proofId: otherProofId, answerNeeded: false, owner: LAN },
  ],
  ownerAnswers,
});
const ONE = caseOf("PR2", due("PR1", BINH));
const TWO = caseOf("PR2", due("PR0", LAN), due("PR1", BINH));
const ALREADY = caseOf("PR2", due("PR0", LAN, { mayAnswer: false }), due("PR1", BINH));

/** The form after the manager picked an answer beside the row of `proofId`. */
const answered = (item: InventoryCase, proofId: string, change: Partial<CaseAnswerForm> = {}): CaseAnswerForm => {
  const row = answerRows(item).find((candidate) => candidate.proofId === proofId);
  return { proofId: "", answer: { value: "SAME_PERSON", about: row?.about ?? "" }, basis: " Both papers in hand ", ...change };
};

describe("the answer about the owners of a decided case", () => {
  it("chosenRow_oneAnswerable_needsNoPick", () => {
    expect(chosenRow(NEW_CASE_ANSWER, answerRows(ONE))?.proofId).toBe("PR1");
    // The other landlord is shown, and this person can't answer about them.
    expect(chosenRow(NEW_CASE_ANSWER, answerRows(ALREADY))?.proofId).toBe("PR1");
    expect(chosenRow({ ...NEW_CASE_ANSWER, proofId: "PR0" }, answerRows(ALREADY))?.proofId).toBe("PR1");
    expect(chosenRow(NEW_CASE_ANSWER, answerRows(TWO))).toBeNull();
    expect(chosenRow({ ...NEW_CASE_ANSWER, proofId: "PR0" }, answerRows(TWO))?.proofId).toBe("PR0");
    expect(chosenRow({ ...NEW_CASE_ANSWER, proofId: "PR9" }, answerRows(TWO))).toBeNull();
    expect(chosenRow(NEW_CASE_ANSWER, [])).toBeNull();
  });

  it("caseAnswerProblems_nothingGiven_namesEachPart", () => {
    expect(caseAnswerProblems(NEW_CASE_ANSWER, TWO)).toEqual({ owner: "required", answer: "required", basis: "required" });
    expect(caseAnswerProblems(NEW_CASE_ANSWER, ONE)).toEqual({ answer: "required", basis: "required" });
    expect(caseAnswerProblems(answered(ONE, "PR1"), ONE)).toEqual({});
    expect(caseAnswerProblems(answered(ONE, "PR1", { basis: "Called 0901234567" }), ONE)).toEqual({ basis: "phone" });
  });

  it("caseAnswerProblems_pickedOwnerIsGone_asksAgain", () => {
    const form = answered(TWO, "PR0", { proofId: "PR0" });
    expect(caseAnswerProblems(form, TWO)).toEqual({});
    const later = caseOf("PR2", due("PR1", BINH), due("PR5", LAN));
    expect(caseAnswerProblems(form, later)).toEqual({ owner: "required", answer: "required" });
    // One is left: nobody has to be picked, and the answer was about the other one.
    expect(caseAnswerProblems(form, ONE)).toEqual({ answer: "required" });
  });

  it("caseAnswerBody_sendsBothProofsAsShown", () => {
    expect(caseAnswerBody(answered(ONE, "PR1"), ONE)).toEqual({
      proofId: "PR1",
      otherProofId: "PR2",
      answer: "SAME_PERSON",
      basis: "Both papers in hand",
      expectedVersion: 8,
    });
    // A home has no evidence of its own to name: null goes back as null.
    const home = caseOf(null, due("PR1", BINH));
    expect(caseAnswerBody(answered(home, "PR1"), home).otherProofId).toBeNull();
    expect(caseAnswerBody(answered(TWO, "PR0", { proofId: "PR0" }), TWO).proofId).toBe("PR0");
  });
});
