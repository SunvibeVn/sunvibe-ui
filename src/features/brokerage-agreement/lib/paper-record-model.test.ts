import { describe, expect, it } from "vitest";

import type { BrokerageAgreementDetail, BrokerageAgreementPage, BrokerageAgreementVersion } from "../types";

import { feePolicyModel } from "./fee-policy-model";
import { PAPER_CANDIDATES_QUERY, paperCandidates, paperRecordLines, paperRecordPart } from "./paper-record-model";
import { versionContent } from "./version-terms-model";

describe("paperCandidates (brokerage-agreement E05-S11, A-1, US-2 AC-4)", () => {
  it("paperCandidates_listRows_awaitingOthersOnly: one page of 50 awaiting confirmation; the rows whose latest version awaits its signed agreement, the current one left out, in the list's order", () => {
    expect(PAPER_CANDIDATES_QUERY).toStrictEqual({ status: ["AWAITING_CONFIRMATION"], page: 0, size: 50 });

    const page: BrokerageAgreementPage = {
      items: [
        { agreementId: "A9", unitCode: "TD-9", status: "AWAITING_CONFIRMATION", latestVersionNo: 3, latestVersionStatus: "AWAITING_OWNER" },
        { agreementId: "A1", unitCode: "TD-1", status: "AWAITING_CONFIRMATION", latestVersionNo: 2, latestVersionStatus: "AWAITING_OWNER" },
        { agreementId: "A5", unitCode: "TD-5", status: "AWAITING_CONFIRMATION", latestVersionNo: 1, latestVersionStatus: "OWNER_CONFIRMED" },
        { agreementId: "A6", unitCode: null, status: "AWAITING_CONFIRMATION", latestVersionNo: 1, latestVersionStatus: "AWAITING_OWNER" },
        { unitCode: "TD-7", status: "AWAITING_CONFIRMATION", latestVersionNo: 1, latestVersionStatus: "AWAITING_OWNER" },
        { agreementId: "A8", unitCode: "TD-8", status: "AWAITING_CONFIRMATION", latestVersionStatus: "AWAITING_OWNER" },
        { agreementId: "A4", status: "AWAITING_CONFIRMATION", latestVersionNo: 2, latestVersionStatus: "AWAITING_OWNER" },
      ],
    };
    expect(paperCandidates(page, "A1")).toStrictEqual([
      { agreementId: "A9", versionNo: 3, unitCode: "TD-9" },
      { agreementId: "A6", versionNo: 1, unitCode: null },
      { agreementId: "A4", versionNo: 2, unitCode: null },
    ]);
    expect(paperCandidates({}, "A1")).toStrictEqual([]);
  });
});

const LOCKED: BrokerageAgreementVersion = {
  versionNo: 2,
  status: "AWAITING_OWNER",
  startDate: "2027-01-01",
  endDate: "2027-06-30",
  sentAt: "2026-12-08T03:00:00Z",
  answerBy: "2026-12-15T03:00:00Z",
};

const DETAIL: BrokerageAgreementDetail = {
  agreementId: "A1",
  unitCode: "TD-1",
  status: "AWAITING_CONFIRMATION",
  dataVersion: 7,
  viewerIsAssignedSale: true,
  paperRecordStatement: { version: "brokerage-paper-record-2026-12", text: "I compared the signed paper document with version 2." },
  versions: [LOCKED, { versionNo: 1, status: "OWNER_REJECTED" }],
};

describe("paperRecordPart (brokerage-agreement E05-S11, spec section 6, US-2 AC-4)", () => {
  it("paperRecordPart_lockedLatestVersion_partOrNull: the latest version locked for signing with the statement the detail answers; none without one", () => {
    const content = versionContent(LOCKED);
    expect(paperRecordPart(DETAIL)).toStrictEqual({
      agreementId: "A1",
      versionNo: 2,
      dataVersion: 7,
      unitCode: "TD-1",
      answerBy: "2026-12-15T03:00:00Z",
      statement: { version: "brokerage-paper-record-2026-12", text: "I compared the signed paper document with version 2." },
      content,
      fee: feePolicyModel(LOCKED.feePolicy, content.proposed),
    });
    expect(paperRecordPart({ ...DETAIL, unitCode: null, versions: [{ ...LOCKED, answerBy: undefined }] })).toMatchObject({
      unitCode: null,
      answerBy: null,
    });

    expect(paperRecordPart({ ...DETAIL, paperRecordStatement: null })).toBeNull();
    expect(paperRecordPart({ ...DETAIL, paperRecordStatement: undefined })).toBeNull();
    expect(paperRecordPart({ ...DETAIL, paperRecordStatement: { version: "brokerage-paper-record-2026-12" } })).toBeNull();
    expect(paperRecordPart({ ...DETAIL, paperRecordStatement: { text: "I compared." } })).toBeNull();
    expect(paperRecordPart({ ...DETAIL, dataVersion: undefined })).toBeNull();
    expect(paperRecordPart({ ...DETAIL, agreementId: undefined })).toBeNull();
    // The latest version is the one recorded: an older one locked does not count.
    expect(paperRecordPart({ ...DETAIL, versions: [{ ...LOCKED, versionNo: 1 }, { versionNo: 2, status: "DRAFT" }] })).toBeNull();
    expect(paperRecordPart({ ...DETAIL, versions: [] })).toBeNull();
  });
});

describe("paperRecordLines (brokerage-agreement E05-S11, spec section 6, S11-D12)", () => {
  it("paperRecordLines_signedRecord_documentLines: a SIGNED record's values as text, the date as a calendar date; none for NOT_SIGNED or no record", () => {
    expect(
      paperRecordLines({
        outcome: "SIGNED",
        recordedAt: "2026-12-09T02:00:00Z",
        documentType: "ANNEX",
        documentNumber: "PL-2026/014",
        signedOn: "2026-12-08",
        ownerSignatoryName: "Tran Thi B",
        sunvibeSignatoryName: "Nguyen Van A",
        sunvibeSignatoryTitle: "Director",
      }),
    ).toStrictEqual({
      documentTypeKey: "paperRecord.ANNEX",
      number: "PL-2026/014",
      signedOnText: "8 Dec 2026",
      ownerSignatoryName: "Tran Thi B",
      sunvibeSignatory: { name: "Nguyen Van A", title: "Director" },
    });
    // A value the answer leaves out has no line; the title alone is no signatory.
    expect(paperRecordLines({ outcome: "SIGNED", documentType: "CONTRACT", sunvibeSignatoryTitle: "Director" })).toStrictEqual({
      documentTypeKey: "paperRecord.CONTRACT",
      number: null,
      signedOnText: null,
      ownerSignatoryName: null,
      sunvibeSignatory: null,
    });
    expect(paperRecordLines({ outcome: "SIGNED", sunvibeSignatoryName: "Nguyen Van A", sunvibeSignatoryTitle: null })).toMatchObject({
      documentTypeKey: null,
      sunvibeSignatory: { name: "Nguyen Van A", title: null },
    });

    expect(paperRecordLines({ outcome: "NOT_SIGNED", recordedAt: "2026-12-09T02:00:00Z", notSignedReason: "Too low." })).toBeNull();
    expect(paperRecordLines(null)).toBeNull();
    expect(paperRecordLines(undefined)).toBeNull();
  });
});
