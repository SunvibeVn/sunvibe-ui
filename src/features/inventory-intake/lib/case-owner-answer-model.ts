import type { CaseOwner, CaseOwnerAnswer, CaseOwnerSide, InventoryCase, OwnerAnswer } from "../types";

import type { CaseDecisionForm } from "./case-decision-form";
import { type IntakeKey, labelOf } from "./labels";
import { DOCUMENT_TYPE_LABEL } from "./paper-owner-text";

// What a duplicate case asks about its owners (paper-owner spec PU-6, E-23): beside a ruling, and later on the decided case.
// The server shows the owners to whoever may answer and checks every answer again; nothing here opens a right.

export const OWNER_ANSWERS: readonly OwnerAnswer[] = ["SAME_PERSON", "OTHER_PERSON"];

/** An answer with the picture of both sides it was picked beside: it never counts for another landlord (P8-D3). */
export type KeptAnswer = { value: OwnerAnswer | ""; about: string };

export const NO_ANSWER: KeptAnswer = { value: "", about: "" };

/** The answer as it still counts: none beside another picture, and none that is no choice any more. */
export function answerFor(kept: KeptAnswer | undefined, about: string, choices: readonly OwnerAnswer[]): OwnerAnswer | "" {
  if (kept === undefined || kept.value === "" || kept.about !== about) return "";
  return choices.includes(kept.value) ? kept.value : "";
}

export type DecisionQuestion =
  | { kind: "none" }
  | { kind: "ask"; about: string; waiting: CaseOwner; other: CaseOwner }
  /** The ruling needs an answer that this person can't give: the owners are not shown to them. */
  | { kind: "notYours" };

const NO_QUESTION: DecisionQuestion = { kind: "none" };

const ownerPicture = (owner: CaseOwner | null | undefined) =>
  owner ? [owner.kind ?? null, owner.fullName ?? null, owner.documentType ?? null, owner.documentDate ?? null] : null;

/** A home has neither id, so its owner is part of the picture. */
const sidePicture = (side: CaseOwnerSide | null | undefined) => [side?.intakeId ?? null, side?.proofId ?? null, ownerPicture(side?.owner)];

/** The intake that would wait after this ruling; null while the manager has not chosen between two. */
function wouldWait({ intake, candidate }: InventoryCase, proceedingIntakeId: string): string | null {
  const own = intake?.intakeId ?? null;
  if (candidate?.kind !== "INTAKE") return own;
  const other = candidate.intakeId ?? null;
  if (proceedingIntakeId === "") return null;
  return proceedingIntakeId === own ? other : proceedingIntakeId === other ? own : null;
}

const sideNotOf = (item: InventoryCase, intakeId: string): CaseOwnerSide | null =>
  item.ownerSides?.find((side) => (side.intakeId ?? null) !== intakeId) ?? null;

/** What "same asset" asks about the owners before it can be saved. */
export function decisionQuestion(item: InventoryCase, form: Pick<CaseDecisionForm, "outcome" | "proceedingIntakeId">): DecisionQuestion {
  if (item.status !== "OPEN" || form.outcome !== "SAME_ASSET") return NO_QUESTION;
  const waitingIntakeId = wouldWait(item, form.proceedingIntakeId);
  if (waitingIntakeId === null) return NO_QUESTION;
  const waiting = item.ownerSides?.find((side) => side.intakeId === waitingIntakeId);
  if (waiting?.answerNeeded !== true) return NO_QUESTION;
  const other = sideNotOf(item, waitingIntakeId);
  if (!waiting.owner || !other?.owner) return { kind: "notYours" };
  return { kind: "ask", about: JSON.stringify([sidePicture(waiting), sidePicture(other)]), waiting: waiting.owner, other: other.owner };
}

/** One landlord of the side that waits, with the answer that stands about them and what this person may answer now. */
export type AnswerRow = {
  proofId: string;
  answer: OwnerAnswer | null;
  answeredAt: string | null;
  due: boolean;
  owner: CaseOwner | null;
  /** Whom the stored answer was about: a name without a paper. */
  otherOwner: CaseOwner | null;
  /** Whom an answer given now is about. */
  otherNow: CaseOwner | null;
  choices: readonly OwnerAnswer[];
  about: string;
};

/** The side that goes on; null while no intake waits. */
export function otherSide(item: InventoryCase): CaseOwnerSide | null {
  return item.waitingIntakeId ? sideNotOf(item, item.waitingIntakeId) : null;
}

/** A stored answer can be corrected, and only one that is due can be given again. */
function choicesOf({ mayAnswer, answer, due }: CaseOwnerAnswer): readonly OwnerAnswer[] {
  if (mayAnswer !== true) return [];
  return !answer || due === true ? OWNER_ANSWERS : OWNER_ANSWERS.filter((value) => value !== answer);
}

/** The server lists every accepted landlord of the side that waits; one that nobody is asked about has no row (P8-D4). */
export function answerRows(item: InventoryCase): AnswerRow[] {
  const other = otherSide(item);
  return (item.ownerAnswers ?? [])
    .filter((entry) => Boolean(entry.answer) || entry.due === true || entry.mayAnswer === true)
    .map((entry) => ({
      proofId: entry.proofId ?? "",
      answer: entry.answer ?? null,
      answeredAt: entry.answeredAt ?? null,
      due: entry.due === true,
      owner: entry.owner ?? null,
      otherOwner: entry.otherOwner ?? null,
      otherNow: other?.owner ?? null,
      choices: item.waitingIntakeId ? choicesOf(entry) : [],
      about: JSON.stringify([item.waitingIntakeId ?? null, entry.proofId ?? null, ownerPicture(entry.owner), sidePicture(other)]),
    }));
}

/** An account and a landlord on paper can't be joined yet, so "same person" ends nothing there (E-24). */
export function withAccount(one: CaseOwner | null, two: CaseOwner | null): boolean {
  return one?.kind === "ACCOUNT" || two?.kind === "ACCOUNT";
}

/** Every decision has a basis: without one, the server keeps it from this reader. */
export function basisHidden(item: InventoryCase): boolean {
  return item.status === "DECIDED" && !item.basis;
}

/** Kind and date of a landlord's paper; null for an account, and while one of them is missing. */
export function paperOf(owner: CaseOwner): { document: IntakeKey; date: string } | null {
  const document = labelOf(DOCUMENT_TYPE_LABEL, owner.documentType);
  return document === null || !owner.documentDate ? null : { document, date: owner.documentDate };
}

/**
 * What each offered answer does, and the way out when unsure. `account`: one of the two has an account. `ends`: "different
 * people" would follow "same person".
 */
export function answerHints(choices: readonly OwnerAnswer[], { account, ends }: { account: boolean; ends: boolean }): IntakeKey[] {
  const hints: IntakeKey[] = [];
  if (choices.includes("SAME_PERSON")) hints.push(account ? "cases.answer.sameHintAccount" : "cases.answer.sameHint");
  if (choices.includes("OTHER_PERSON")) hints.push("cases.answer.otherHint", ...(ends ? (["cases.answer.otherEnds"] as const) : []));
  return [...hints, "cases.answer.unsure"];
}
