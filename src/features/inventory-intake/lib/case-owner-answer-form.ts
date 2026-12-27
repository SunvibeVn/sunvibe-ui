import type { CaseOwnerAnswerInput, InventoryCase, OwnerAnswer } from "../types";

import { answerFor, type AnswerRow, answerRows, type KeptAnswer, NO_ANSWER, otherSide } from "./case-owner-answer-model";
import { cleanText, REASON_MAX, type TextProblem, textProblem } from "./intake-text";

// The form that answers about the owners of a decided case (paper-owner spec PU-6).

/** `proofId`: the landlord picked among several; not needed while only one can be answered about. */
export type CaseAnswerForm = { proofId: string; answer: KeptAnswer; basis: string };

export const NEW_CASE_ANSWER: CaseAnswerForm = { proofId: "", answer: NO_ANSWER, basis: "" };

export type CaseAnswerProblems = { owner?: "required"; answer?: "required"; basis?: TextProblem };

/** The landlord the answer is about: the only one this person can answer about, or the one picked. */
export function chosenRow(form: CaseAnswerForm, rows: readonly AnswerRow[]): AnswerRow | null {
  const open = rows.filter((row) => row.choices.length > 0);
  return open.length === 1 ? open[0] : (open.find((row) => row.proofId === form.proofId) ?? null);
}

export function caseAnswerProblems(form: CaseAnswerForm, item: InventoryCase): CaseAnswerProblems {
  const problems: CaseAnswerProblems = {};
  const row = chosenRow(form, answerRows(item));
  if (row === null) problems.owner = "required";
  if (row === null || answerFor(form.answer, row.about, row.choices) === "") problems.answer = "required";
  const basis = textProblem(form.basis, REASON_MAX);
  if (basis !== null) problems.basis = basis;
  return problems;
}

/** For a form without problems. Both proofs go back as the case showed them, so the server sees when either has changed. */
export function caseAnswerBody(form: CaseAnswerForm, item: InventoryCase): CaseOwnerAnswerInput {
  return {
    proofId: chosenRow(form, answerRows(item))?.proofId ?? "",
    otherProofId: otherSide(item)?.proofId ?? null,
    answer: form.answer.value as OwnerAnswer,
    basis: cleanText(form.basis),
    expectedVersion: item.version ?? 0,
  };
}
