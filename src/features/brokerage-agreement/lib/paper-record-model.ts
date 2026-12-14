import type {
  AgreementListQuery,
  BrokerageAgreementDetail,
  BrokerageAgreementListItem,
  BrokerageAgreementPage,
  BrokerageAgreementPaperRecord,
  BrokerageAgreementVersion,
  PaperDocumentType,
} from "../types";

import { calendarDateText } from "./date-text";
import { type FeePolicyView, feePolicyModel } from "./fee-policy-model";
import type { EligibilityKey } from "./reason-text";
import { type VersionContent, versionContent } from "./version-terms-model";

/**
 * The list's query for the other versions a document may cover (brokerage-agreement E05-S11, A-1): one page of 50 of the
 * agreements awaiting confirmation. The list holds no owner (BR-17): the server checks that every version is the same
 * owner's (409 `AGREEMENT_PAPER_OWNERS_DIFFER`).
 */
export const PAPER_CANDIDATES_QUERY: AgreementListQuery = { status: ["AWAITING_CONFIRMATION"], page: 0, size: 50 };

/** Another agreement whose latest version awaits its signed agreement, as the "Add another version" list shows it. */
export type PaperCandidate = { agreementId: string; versionNo: number; unitCode: string | null };

const present = (value: string | null | undefined): value is string => typeof value === "string" && value !== "";

/**
 * The candidates of a list page (A-1, US-2 AC-4): the rows whose latest version is locked for signing, each with its id
 * and number, the current agreement left out, in the list's order.
 */
export function paperCandidates(page: BrokerageAgreementPage, currentAgreementId: string): PaperCandidate[] {
  return (page.items ?? [])
    .filter(
      (item): item is BrokerageAgreementListItem & { agreementId: string; latestVersionNo: number } =>
        present(item.agreementId) &&
        item.agreementId !== currentAgreementId &&
        item.latestVersionStatus === "AWAITING_OWNER" &&
        typeof item.latestVersionNo === "number",
    )
    .map((item) => ({ agreementId: item.agreementId, versionNo: item.latestVersionNo, unitCode: item.unitCode ?? null }));
}

/**
 * One version a record covers, as the record dialog shows and sends it (US-2 AC-4, S11-D4): its agreement, number, the
 * data version of the detail read, the unit code (null without one), the record's deadline (an instant in UTC, null when
 * the answer leaves it out), the statement the detail answers for it, and the version in full (its terms and fee policy).
 */
export type PaperRecordPart = {
  agreementId: string;
  versionNo: number;
  dataVersion: number;
  unitCode: string | null;
  answerBy: string | null;
  statement: { version: string; text: string };
  content: VersionContent;
  fee: FeePolicyView;
};

/**
 * The part of a detail that awaits its signed agreement (spec section 6): its latest version, locked for signing, with
 * the recording statement the detail answers for it; null when the detail answers no statement, no id or no data
 * version, or its latest version is not locked for signing.
 */
export function paperRecordPart(detail: BrokerageAgreementDetail): PaperRecordPart | null {
  const { agreementId, dataVersion, unitCode, paperRecordStatement, versions } = detail;
  if (!present(agreementId) || typeof dataVersion !== "number") return null;
  if (!present(paperRecordStatement?.version) || !present(paperRecordStatement.text)) return null;
  const latest = (versions ?? []).reduce<BrokerageAgreementVersion | null>(
    (found, version) => (found === null || (version.versionNo ?? 0) > (found.versionNo ?? 0) ? version : found),
    null,
  );
  if (latest === null || latest.status !== "AWAITING_OWNER" || typeof latest.versionNo !== "number") return null;
  const content = versionContent(latest);
  return {
    agreementId,
    versionNo: latest.versionNo,
    dataVersion,
    unitCode: unitCode ?? null,
    answerBy: present(latest.answerBy) ? latest.answerBy : null,
    statement: { version: paperRecordStatement.version, text: paperRecordStatement.text },
    content,
    // Both panels read one "proposed" flag, as the version list does (S4-D15).
    fee: feePolicyModel(latest.feePolicy, content.proposed),
  };
}

/**
 * The read-only document of a SIGNED record (spec section 6, S11-D12): its type's text, number, signing date as a
 * calendar date, the owner's signatory, and Sunvibe's signatory with the title. A value the answer leaves out has no
 * line (null); a title without a name is no signatory. Private values (BR-17), shown only on the staff page, as text.
 */
export type PaperRecordLines = {
  documentTypeKey: EligibilityKey | null;
  number: string | null;
  signedOnText: string | null;
  ownerSignatoryName: string | null;
  sunvibeSignatory: { name: string; title: string | null } | null;
};

/** `Record` over the generated union: a document type without a text fails `npm run typecheck`. */
const DOCUMENT_TYPE_TEXT: Record<PaperDocumentType, EligibilityKey> = {
  CONTRACT: "paperRecord.CONTRACT",
  ANNEX: "paperRecord.ANNEX",
};

/** The lines of a SIGNED record; none for a NOT_SIGNED one, whose time and reason are the version's answer lines. */
export function paperRecordLines(record: BrokerageAgreementPaperRecord | null | undefined): PaperRecordLines | null {
  if (record?.outcome !== "SIGNED") return null;
  const { documentType, documentNumber, signedOn, ownerSignatoryName, sunvibeSignatoryName, sunvibeSignatoryTitle } = record;
  return {
    documentTypeKey:
      typeof documentType === "string" && Object.hasOwn(DOCUMENT_TYPE_TEXT, documentType)
        ? DOCUMENT_TYPE_TEXT[documentType]
        : null,
    number: present(documentNumber) ? documentNumber : null,
    signedOnText: present(signedOn) ? calendarDateText(signedOn) : null,
    ownerSignatoryName: present(ownerSignatoryName) ? ownerSignatoryName : null,
    sunvibeSignatory: present(sunvibeSignatoryName)
      ? { name: sunvibeSignatoryName, title: present(sunvibeSignatoryTitle) ? sunvibeSignatoryTitle : null }
      : null,
  };
}
