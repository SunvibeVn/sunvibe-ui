import type { LandlordEvidenceInput, PaperDocumentType } from "../types";

import { cleanText } from "./intake-text";

// What a landlord's paper says, as the Sale types it (property-create paper owner 4.2, PA-2, PA-4, BR-25). The rules are the
// server's; it stays the authority, and it alone knows whether a number may be recorded.

export const NAME_MIN = 2;
export const NAME_MAX = 100;
/** Room for marks between the digits; the rules look at the text without them. */
export const PHONE_BOX_MAX = 30;
const EARLIEST = "1900-01-01";

const DIGIT = /\p{Nd}/u;
/** Control and format characters and line breaks: a name that holds one looks like another name. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
/** The white space of the server, which is ASCII alone. */
const PHONE_MARKS = /[ \t\n\r\f\v.\-()]/g;
const PHONE = /^(?:0|\+84)[1-9][0-9]{8}$/;
const FILE_REFERENCE = /^HS-20[0-9]{2}-[0-9]{5}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type PaperValues = {
  fullName: string;
  documentType: PaperDocumentType | "";
  /** `yyyy-MM-dd`, Vietnam. */
  documentDate: string;
  fileReference: string;
};
export type EvidenceValues = PaperValues & { phone: string };
export type EvidenceField = keyof EvidenceValues;
export type EvidenceProblem = "required" | "nameLength" | "nameDigits" | "invalid" | "phone" | "tooLate" | "tooEarly" | "reference";
export type EvidenceProblems = Partial<Record<EvidenceField, EvidenceProblem>>;

export const EMPTY_EVIDENCE: EvidenceValues = { fullName: "", phone: "", documentType: "", documentDate: "", fileReference: "" };

export function nameProblem(value: string): EvidenceProblem | null {
  const name = cleanText(value);
  if (name === "") return "required";
  if (HIDDEN.test(name)) return "invalid";
  if (name.length < NAME_MIN || name.length > NAME_MAX) return "nameLength";
  // A circled or raised digit is one too, as the server reads it.
  return DIGIT.test(name.normalize("NFKC")) ? "nameDigits" : null;
}

function dateProblem(value: string, today: string): EvidenceProblem | null {
  if (value === "") return "required";
  // A date field takes years of up to six digits, which no longer compare as text.
  if (!DAY.test(value) || value > today) return "tooLate";
  return value < EARLIEST ? "tooEarly" : null;
}

function patternProblem(value: string, pattern: RegExp, problem: EvidenceProblem): EvidenceProblem | null {
  if (value === "") return "required";
  return pattern.test(value) ? null : problem;
}

export const phoneProblem = (value: string): EvidenceProblem | null => patternProblem(value.trim().replace(PHONE_MARKS, ""), PHONE, "phone");

/** The nine digits that tell two Vietnamese numbers apart, whichever way they are written. */
export const phoneDigits = (value: string): string => value.trim().replace(PHONE_MARKS, "").replace(/^(?:0|\+84)/, "");

const problemsOf = (found: Record<string, EvidenceProblem | null>): EvidenceProblems =>
  Object.fromEntries(Object.entries(found).filter(([, problem]) => problem !== null)) as EvidenceProblems;

/** What is wrong with the paper itself, whoever's number goes with it; `today` is the day in Vietnam. */
export function paperProblems(values: PaperValues, today: string): Omit<EvidenceProblems, "phone"> {
  return problemsOf({
    fullName: nameProblem(values.fullName),
    documentType: values.documentType === "" ? "required" : null,
    documentDate: dateProblem(values.documentDate, today),
    fileReference: patternProblem(values.fileReference.trim(), FILE_REFERENCE, "reference"),
  });
}

/** `{}` when the evidence can be sent; `today` is the day in Vietnam. */
export function evidenceProblems(values: EvidenceValues, today: string): EvidenceProblems {
  return { ...paperProblems(values, today), ...problemsOf({ phone: phoneProblem(values.phone) }) };
}

/** The body of checked values. */
export function evidenceBody(values: EvidenceValues, version: number | null | undefined): LandlordEvidenceInput {
  return {
    fullName: cleanText(values.fullName),
    phone: values.phone.trim(),
    documentType: values.documentType as PaperDocumentType,
    documentDate: values.documentDate,
    fileReference: values.fileReference.trim(),
    expectedVersion: version ?? null,
  };
}
