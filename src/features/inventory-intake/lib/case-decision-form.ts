import type { CaseListQuery } from "../services/cases-api";
import type { CaseDecisionInput, CaseOutcome, InventoryCase, InventoryCasePage, OwnerAnswer } from "../types";

import { answerFor, decisionQuestion, type KeptAnswer, OWNER_ANSWERS } from "./case-owner-answer-model";
import { cleanText, REASON_MAX, type TextProblem, textProblem } from "./intake-text";

// The case pages (property-create intake 4.10, 7.2): the list a manager may read and the decision on one case. The server
// filters out whoever worked a side and checks the decision again.

export const CASE_PAGE_SIZE = 20;

export function caseListQuery(status: CaseListQuery["status"], page: number): CaseListQuery {
  return { status, page, size: CASE_PAGE_SIZE };
}

export function casePageCount(page: Pick<InventoryCasePage, "totalElements">): number {
  return Math.ceil((page.totalElements ?? 0) / CASE_PAGE_SIZE);
}

/** `ownerAnswer`: whether the two owners are one person, where the ruling asks for it (paper-owner spec PU-6). */
export type CaseDecisionForm = { outcome: CaseOutcome | ""; proceedingIntakeId: string; basis: string; ownerAnswer?: KeptAnswer };

export const NEW_DECISION: CaseDecisionForm = { outcome: "", proceedingIntakeId: "", basis: "" };

/** Another outcome asks another question, so the answer about the owners goes. */
export const withOutcome = ({ proceedingIntakeId, basis }: CaseDecisionForm, outcome: CaseDecisionForm["outcome"]): CaseDecisionForm => ({
  outcome,
  proceedingIntakeId,
  basis,
});

/** Another side would wait, so the answer about the owners goes. */
export const withProceeding = ({ outcome, basis }: CaseDecisionForm, proceedingIntakeId: string): CaseDecisionForm => ({
  outcome,
  proceedingIntakeId,
  basis,
});

/** `notYours`: the ruling needs an answer about the owners that this person can't give. */
export type DecisionProblems = {
  outcome?: "required";
  proceeding?: "required";
  ownerAnswer?: "required" | "notYours";
  basis?: TextProblem;
};

export const isDecidable = (item: Pick<InventoryCase, "status">): boolean => item.status === "OPEN";

/** The two sides of a case between intakes; none for a property candidate. */
export function proceedingChoices(item: Pick<InventoryCase, "intake" | "candidate">): { intakeId: string; code: string }[] {
  const own = item.intake?.intakeId;
  const other = item.candidate?.intakeId;
  if (item.candidate?.kind !== "INTAKE" || !own || !other) return [];
  return [
    { intakeId: own, code: item.intake?.leadCode ?? "" },
    { intakeId: other, code: item.candidate.code ?? "" },
  ];
}

/** Who goes on is named only for the same asset between two intakes (spec 7.2). */
const namesProceeding = (form: CaseDecisionForm, item: InventoryCase): boolean =>
  form.outcome === "SAME_ASSET" && proceedingChoices(item).length > 0;

/** What the form says about the two owners of the ruling it holds; "" while nothing is asked, or nothing is said yet. */
export function decisionAnswer(form: CaseDecisionForm, item: InventoryCase): OwnerAnswer | "" {
  const question = decisionQuestion(item, form);
  return question.kind === "ask" ? answerFor(form.ownerAnswer, question.about, OWNER_ANSWERS) : "";
}

/** This ruling goes without an answer about the owners, so its basis is read by everybody who can open the case (spec 16). */
export function isBasisReadByAll(form: CaseDecisionForm, item: InventoryCase): boolean {
  if (form.outcome === "" || decisionQuestion(item, form).kind !== "none") return false;
  return !namesProceeding(form, item) || form.proceedingIntakeId !== "";
}

export function decisionProblems(form: CaseDecisionForm, item: InventoryCase): DecisionProblems {
  const problems: DecisionProblems = {};
  if (form.outcome === "") problems.outcome = "required";
  const sides = proceedingChoices(item).map((choice) => choice.intakeId);
  if (namesProceeding(form, item) && !sides.includes(form.proceedingIntakeId)) problems.proceeding = "required";
  const question = decisionQuestion(item, form);
  if (question.kind === "notYours") problems.ownerAnswer = "notYours";
  else if (question.kind === "ask" && decisionAnswer(form, item) === "") problems.ownerAnswer = "required";
  const basis = textProblem(form.basis, REASON_MAX);
  if (basis !== null) problems.basis = basis;
  return problems;
}

export function decisionBody(form: CaseDecisionForm, item: InventoryCase): CaseDecisionInput {
  const ownerAnswer = decisionAnswer(form, item);
  return {
    outcome: form.outcome,
    ...(namesProceeding(form, item) ? { proceedingIntakeId: form.proceedingIntakeId } : {}),
    ...(ownerAnswer === "" ? {} : { ownerAnswer }),
    basis: cleanText(form.basis),
    expectedVersion: item.version,
  };
}
