import type {
  BrokerageAgreementPaperDocumentInput,
  BrokerageAgreementPaperRecordRequest,
  PaperDocumentType,
} from "../types";

import type { EligibilityKey } from "./reason-text";

/**
 * The form of the signed agreement's record without JSX (brokerage-agreement E05-S11, S11-D3, S11-D4): the document's
 * type, number, signing date (`yyyy-MM-dd` as the date input gives it) and both signatories as written on it, and one
 * statement box per version, keyed by its agreement's id. The values are private (BR-17): they live in the form and the
 * one request only. The type starts as the contract, the document of every version 1.
 */
export type PaperRecordValues = {
  documentType: PaperDocumentType;
  number: string;
  signedOn: string;
  ownerSignatoryName: string;
  sunvibeSignatoryName: string;
  sunvibeSignatoryTitle: string;
  ticked: Record<string, boolean>;
};

export const EMPTY_PAPER_RECORD_VALUES: PaperRecordValues = {
  documentType: "CONTRACT",
  number: "",
  signedOn: "",
  ownerSignatoryName: "",
  sunvibeSignatoryName: "",
  sunvibeSignatoryTitle: "",
  ticked: {},
};

/** The fields of the document, named as the request names them, so an entry `document.<field>` maps to its field. */
export type PaperDocumentField = keyof BrokerageAgreementPaperDocumentInput;

/** One version the document covers: its agreement, its number and the data version of the detail the page read. */
export type PaperRecordItem = { agreementId: string; versionNo: number; dataVersion: number };

/** The server's bounds after trimming (spec section 4.1), in UTF-16 units as it counts them. */
export const NUMBER_MAX = 50;
export const SIGNATORY_MAX = 100;

const TEXT_FIELDS = [
  { field: "number", max: NUMBER_MAX, error: "paperRecord.errors.number" },
  { field: "ownerSignatoryName", max: SIGNATORY_MAX, error: "paperRecord.errors.name" },
  { field: "sunvibeSignatoryName", max: SIGNATORY_MAX, error: "paperRecord.errors.name" },
  { field: "sunvibeSignatoryTitle", max: SIGNATORY_MAX, error: "paperRecord.errors.title" },
] as const satisfies readonly { field: PaperDocumentField & keyof PaperRecordValues; max: number; error: EligibilityKey }[];

/** An annex is for a later version: it is not offered while a version 1 is among the versions (spec section 4.1). */
export function annexAllowed(items: readonly { versionNo: number }[]): boolean {
  return items.every((item) => item.versionNo !== 1);
}

/**
 * The browser's checks (spec sections 4.1 and 6): each text required and within its bound after trimming, the date
 * required, an annex only without a version 1. The date window and the character rule are the server's (the page
 * compares no clock): its 400 shows their texts.
 */
export function paperRecordErrors(
  values: PaperRecordValues,
  items: readonly PaperRecordItem[],
): Partial<Record<PaperDocumentField, EligibilityKey>> {
  const errors: Partial<Record<PaperDocumentField, EligibilityKey>> = {};
  if (values.documentType === "ANNEX" && !annexAllowed(items)) errors.type = "paperRecord.errors.documentType";
  for (const { field, max, error } of TEXT_FIELDS) {
    const length = values[field].trim().length;
    if (length === 0 || length > max) errors[field] = error;
  }
  if (values.signedOn.trim() === "") errors.signedOn = "paperRecord.errors.signedOn";
  return errors;
}

/** Whether the statement box of every version is ticked (US-2 AC-4); never with no version. */
export function allTicked(values: PaperRecordValues, items: readonly PaperRecordItem[]): boolean {
  return items.length > 0 && items.every((item) => values.ticked[item.agreementId] === true);
}

/**
 * The one request of a record (brokerage-agreement US-2 AC-1, AC-4, S11-D4): the statement version the page read, the
 * document with each text trimmed (the server bounds a text after trimming it), and one item per version in the order
 * given, each with the data version the page read; null while a box is unticked or a check fails.
 */
export function paperRecordBody(
  values: PaperRecordValues,
  items: readonly PaperRecordItem[],
  statementVersion: string,
): BrokerageAgreementPaperRecordRequest | null {
  if (!allTicked(values, items) || Object.keys(paperRecordErrors(values, items)).length > 0) return null;
  return {
    statementVersion,
    document: {
      type: values.documentType,
      number: values.number.trim(),
      signedOn: values.signedOn,
      ownerSignatoryName: values.ownerSignatoryName.trim(),
      sunvibeSignatoryName: values.sunvibeSignatoryName.trim(),
      sunvibeSignatoryTitle: values.sunvibeSignatoryTitle.trim(),
    },
    versions: items.map((item) => ({
      agreementId: item.agreementId,
      versionNo: item.versionNo,
      expectedDataVersion: item.dataVersion,
    })),
  };
}
