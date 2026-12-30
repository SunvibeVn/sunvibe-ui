import { describe, expect, it } from "vitest";

import { INVENTORY_CASE_ROLES, INVENTORY_CASES_PATH } from "@/features/workspace";

import type { InventoryCase } from "../types";

import {
  type CaseDecisionForm,
  CASE_PAGE_SIZE,
  caseListQuery,
  casePageCount,
  decisionBody,
  decisionProblems,
  isDecidable,
  NEW_DECISION,
  proceedingChoices,
  withOutcome,
  withProceeding,
} from "./case-decision-form";
import { decisionQuestion } from "./case-owner-answer-model";
import { CASES_PATH } from "./intake-routes";
import { MANAGER_ROLES } from "./intake-viewer";

const property: InventoryCase = {
  caseId: "C1",
  status: "OPEN",
  version: 4,
  intake: { intakeId: "I1", leadCode: "R-1" },
  candidate: { kind: "PROPERTY", code: "SV-1", intakeId: null, earlierRulings: [], surveyedPlaces: [] },
};
const intakes: InventoryCase = { ...property, candidate: { kind: "INTAKE", code: "R-2", intakeId: "I2", earlierRulings: [], surveyedPlaces: [] } };

describe("the decision form", () => {
  it("case_decisionForm_rules: wants an outcome and a basis", () => {
    expect(decisionProblems(NEW_DECISION, property)).toEqual({ outcome: "required", basis: "required" });
  });

  it("case_decisionForm_rules: different assets need nothing more", () => {
    expect(decisionProblems({ ...NEW_DECISION, outcome: "DIFFERENT_ASSET", basis: "Other house" }, intakes)).toEqual({});
  });

  it("case_decisionForm_rules: the same asset on a property names no intake", () => {
    const form = { ...NEW_DECISION, outcome: "SAME_ASSET" as const, basis: "Same house" };
    expect(decisionProblems(form, property)).toEqual({});
    expect(decisionBody({ ...form, proceedingIntakeId: "I1" }, property)).toEqual({ outcome: "SAME_ASSET", basis: "Same house", expectedVersion: 4 });
  });

  it("case_decisionForm_rules: the same asset between two intakes names the one that goes on, one of the two", () => {
    const form = { ...NEW_DECISION, outcome: "SAME_ASSET" as const, basis: "Same house" };
    expect(decisionProblems(form, intakes)).toEqual({ proceeding: "required" });
    expect(decisionProblems({ ...form, proceedingIntakeId: "OTHER" }, intakes)).toEqual({ proceeding: "required" });
    expect(decisionProblems({ ...form, proceedingIntakeId: "I2" }, intakes)).toEqual({});
    expect(decisionBody({ ...form, proceedingIntakeId: "I2" }, intakes)).toEqual({
      outcome: "SAME_ASSET",
      proceedingIntakeId: "I2",
      basis: "Same house",
      expectedVersion: 4,
    });
  });

  it("case_decisionForm_rules: different assets send no intake, even if one was picked first", () => {
    expect(decisionBody({ outcome: "DIFFERENT_ASSET", proceedingIntakeId: "I2", basis: " Other " }, intakes)).toEqual({
      outcome: "DIFFERENT_ASSET",
      basis: "Other",
      expectedVersion: 4,
    });
  });

  it("case_decisionForm_rules: offers the two sides only for two intakes", () => {
    expect(proceedingChoices(property)).toEqual([]);
    expect(proceedingChoices(intakes)).toEqual([
      { intakeId: "I1", code: "R-1" },
      { intakeId: "I2", code: "R-2" },
    ]);
  });

  it("case_decisionForm_rules: only an open case can be decided", () => {
    expect(isDecidable(property)).toBe(true);
    expect(isDecidable({ ...property, status: "DECIDED" })).toBe(false);
    expect(isDecidable({ ...property, status: "CLOSED" })).toBe(false);
  });

  it("case_decisionForm_rules: refuses a phone number in the basis", () => {
    expect(decisionProblems({ ...NEW_DECISION, outcome: "DIFFERENT_ASSET", basis: "Called 0901234567" }, property)).toEqual({ basis: "phone" });
  });
});

describe("the answer a decision carries", () => {
  const paper = { kind: "PAPER", fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" } as const;
  const other = { ...paper, fullName: "Lê Thị Lan" };
  const sides = (owner: typeof paper | null, answerNeeded = true): InventoryCase["ownerSides"] => [
    { intakeId: "I1", proofId: "PR1", answerNeeded, owner },
    { intakeId: "I2", proofId: "PR2", answerNeeded, owner: owner === null ? null : other },
  ];
  const asked: InventoryCase = { ...intakes, ownerSides: sides(paper) };
  const ruling: CaseDecisionForm = { outcome: "SAME_ASSET", proceedingIntakeId: "I2", basis: "Same house" };
  /** The form after the manager picked "same person" beside the question on screen. */
  const answered = (form: CaseDecisionForm, item: InventoryCase): CaseDecisionForm => {
    const question = decisionQuestion(item, form);
    return { ...form, ownerAnswer: { value: "SAME_PERSON", about: question.kind === "ask" ? question.about : "" } };
  };

  it("decisionProblems_questionWithoutAnAnswer_isRequired", () => {
    expect(decisionProblems(ruling, asked)).toEqual({ ownerAnswer: "required" });
    const form = answered(ruling, asked);
    expect(decisionProblems(form, asked)).toEqual({});
    expect(decisionBody(form, asked)).toEqual({
      outcome: "SAME_ASSET",
      proceedingIntakeId: "I2",
      ownerAnswer: "SAME_PERSON",
      basis: "Same house",
      expectedVersion: 4,
    });
    // Somebody else stands on one side now: what was said about the two before does not count.
    const changed: InventoryCase = { ...asked, ownerSides: [sides(paper)![0], { ...sides(paper)![1], proofId: "PR9" }] };
    expect(decisionProblems(form, changed)).toEqual({ ownerAnswer: "required" });
  });

  it("decisionProblems_notYours_blocksOnlyThatRuling", () => {
    const hidden: InventoryCase = { ...intakes, ownerSides: sides(null) };
    expect(decisionProblems(ruling, hidden)).toEqual({ ownerAnswer: "notYours" });
    expect(decisionProblems({ ...ruling, outcome: "DIFFERENT_ASSET" }, hidden)).toEqual({});
  });

  it("decisionBody_answerOfAnotherQuestion_isNotSent", () => {
    const form = answered(ruling, asked);
    const body = { basis: "Same house", expectedVersion: 4 };
    // Another outcome, or another side that goes on: another question. Back again, it is asked anew.
    const other = withOutcome(form, "DIFFERENT_ASSET");
    expect(decisionBody(other, asked)).toEqual({ ...body, outcome: "DIFFERENT_ASSET" });
    expect(decisionProblems(withOutcome(other, "SAME_ASSET"), asked)).toEqual({ ownerAnswer: "required" });
    const swapped = withProceeding(form, "I1");
    expect(decisionProblems(swapped, asked)).toEqual({ ownerAnswer: "required" });
    expect(decisionProblems(withProceeding(swapped, "I2"), asked)).toEqual({ ownerAnswer: "required" });
    expect(withProceeding(form, "I1")).toEqual({ outcome: "SAME_ASSET", proceedingIntakeId: "I1", basis: "Same house" });
    // Nothing is asked any more: the server refuses an answer nobody asked for.
    expect(decisionBody(form, { ...intakes, ownerSides: sides(paper, false) })).toEqual({ ...body, outcome: "SAME_ASSET", proceedingIntakeId: "I2" });
  });
});

describe("the case list", () => {
  it("case_listPagedAndFiltered: asks for one status and one page of twenty", () => {
    expect(CASE_PAGE_SIZE).toBe(20);
    expect(caseListQuery("OPEN", 0)).toEqual({ status: "OPEN", page: 0, size: 20 });
    expect(caseListQuery("DECIDED", 2)).toEqual({ status: "DECIDED", page: 2, size: 20 });
  });

  it("case_listPagedAndFiltered: counts pages from what the server left after its filter", () => {
    expect(casePageCount({ totalElements: 0 })).toBe(0);
    expect(casePageCount({ totalElements: 20 })).toBe(1);
    expect(casePageCount({ totalElements: 21 })).toBe(2);
    expect(casePageCount({})).toBe(0);
  });

  it("names the same path and roles as the workspace menu", () => {
    expect(CASES_PATH).toBe(INVENTORY_CASES_PATH);
    expect(MANAGER_ROLES).toEqual(INVENTORY_CASE_ROLES);
  });
});
