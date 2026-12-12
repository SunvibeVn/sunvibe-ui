import { describe, expect, it } from "vitest";

import {
  allTicked,
  annexAllowed,
  EMPTY_PAPER_RECORD_VALUES,
  type PaperRecordItem,
  type PaperRecordValues,
  paperRecordBody,
  paperRecordErrors,
} from "./paper-record-form";

const STATEMENT_VERSION = "brokerage-paper-record-2026-12";

const ITEMS: PaperRecordItem[] = [
  { agreementId: "A1", versionNo: 2, dataVersion: 7 },
  { agreementId: "A2", versionNo: 3, dataVersion: 4 },
];

const FILLED: PaperRecordValues = {
  documentType: "ANNEX",
  number: "  PL-2026/014  ",
  signedOn: "2026-12-08",
  ownerSignatoryName: " Tran Thi B ",
  sunvibeSignatoryName: "Nguyen Van A ",
  sunvibeSignatoryTitle: " Director",
  ticked: { A1: true, A2: true },
};

describe("paperRecordErrors (brokerage-agreement E05-S11, S11-D3, spec section 4.1)", () => {
  it("paperRecordValues_missingOrLong_fieldErrors: every text is required after trimming and within its bound in UTF-16 units; the date is required", () => {
    expect(EMPTY_PAPER_RECORD_VALUES.documentType).toBe("CONTRACT");
    expect(paperRecordErrors(EMPTY_PAPER_RECORD_VALUES, ITEMS)).toEqual({
      number: "paperRecord.errors.number",
      signedOn: "paperRecord.errors.signedOn",
      ownerSignatoryName: "paperRecord.errors.name",
      sunvibeSignatoryName: "paperRecord.errors.name",
      sunvibeSignatoryTitle: "paperRecord.errors.title",
    });
    // Spaces only are missing.
    expect(
      paperRecordErrors(
        { ...FILLED, number: "   ", signedOn: " ", ownerSignatoryName: "\t", sunvibeSignatoryName: " ", sunvibeSignatoryTitle: "  " },
        ITEMS,
      ),
    ).toEqual({
      number: "paperRecord.errors.number",
      signedOn: "paperRecord.errors.signedOn",
      ownerSignatoryName: "paperRecord.errors.name",
      sunvibeSignatoryName: "paperRecord.errors.name",
      sunvibeSignatoryTitle: "paperRecord.errors.title",
    });
    expect(paperRecordErrors(FILLED, ITEMS)).toEqual({});

    // The bounds after trimming: 50 for the number, 100 for the names and the title.
    expect(paperRecordErrors({ ...FILLED, number: ` ${"N".repeat(50)} ` }, ITEMS)).toEqual({});
    expect(paperRecordErrors({ ...FILLED, number: "N".repeat(51) }, ITEMS)).toEqual({ number: "paperRecord.errors.number" });
    expect(
      paperRecordErrors(
        { ...FILLED, ownerSignatoryName: "O".repeat(100), sunvibeSignatoryName: "S".repeat(100), sunvibeSignatoryTitle: "T".repeat(100) },
        ITEMS,
      ),
    ).toEqual({});
    expect(
      paperRecordErrors(
        { ...FILLED, ownerSignatoryName: "O".repeat(101), sunvibeSignatoryName: "S".repeat(101), sunvibeSignatoryTitle: "T".repeat(101) },
        ITEMS,
      ),
    ).toEqual({
      ownerSignatoryName: "paperRecord.errors.name",
      sunvibeSignatoryName: "paperRecord.errors.name",
      sunvibeSignatoryTitle: "paperRecord.errors.title",
    });
    // UTF-16 units, as the server counts: 50 emoji are 100 units, one letter more is too long.
    const emoji = "\u{1F600}".repeat(50);
    expect(paperRecordErrors({ ...FILLED, ownerSignatoryName: emoji }, ITEMS)).toEqual({});
    expect(paperRecordErrors({ ...FILLED, ownerSignatoryName: `${emoji}a` }, ITEMS)).toEqual({
      ownerSignatoryName: "paperRecord.errors.name",
    });
  });
});

describe("paperRecordBody (brokerage-agreement US-2 AC-1, AC-4, S11-D4)", () => {
  it("paperRecordBody_annexAndItems_trimmedBody: the statement version, the document with each text trimmed and one item per version in the order given", () => {
    expect(allTicked(FILLED, ITEMS)).toBe(true);
    expect(paperRecordBody(FILLED, ITEMS, STATEMENT_VERSION)).toStrictEqual({
      statementVersion: STATEMENT_VERSION,
      document: {
        type: "ANNEX",
        number: "PL-2026/014",
        signedOn: "2026-12-08",
        ownerSignatoryName: "Tran Thi B",
        sunvibeSignatoryName: "Nguyen Van A",
        sunvibeSignatoryTitle: "Director",
      },
      versions: [
        { agreementId: "A1", versionNo: 2, expectedDataVersion: 7 },
        { agreementId: "A2", versionNo: 3, expectedDataVersion: 4 },
      ],
    });

    // No body while a box is unticked, a check fails, or no version is given.
    const oneUnticked = { ...FILLED, ticked: { A1: true } };
    expect(allTicked(oneUnticked, ITEMS)).toBe(false);
    expect(paperRecordBody(oneUnticked, ITEMS, STATEMENT_VERSION)).toBeNull();
    expect(paperRecordBody({ ...FILLED, ticked: { A1: true, A2: false } }, ITEMS, STATEMENT_VERSION)).toBeNull();
    expect(paperRecordBody({ ...FILLED, number: " " }, ITEMS, STATEMENT_VERSION)).toBeNull();
    expect(allTicked(FILLED, [])).toBe(false);
    expect(paperRecordBody(FILLED, [], STATEMENT_VERSION)).toBeNull();
  });

  it("paperRecordBody_versionOne_annexRefused: an annex is not offered while a version 1 is recorded; the contract is", () => {
    const withVersionOne: PaperRecordItem[] = [ITEMS[0], { agreementId: "A3", versionNo: 1, dataVersion: 2 }];
    const ticked = { A1: true, A3: true };
    expect(annexAllowed(ITEMS)).toBe(true);
    expect(annexAllowed(withVersionOne)).toBe(false);
    expect(paperRecordErrors({ ...FILLED, ticked }, withVersionOne)).toEqual({ type: "paperRecord.errors.documentType" });
    expect(paperRecordBody({ ...FILLED, ticked }, withVersionOne, STATEMENT_VERSION)).toBeNull();

    const contract = paperRecordBody({ ...FILLED, documentType: "CONTRACT", ticked }, withVersionOne, STATEMENT_VERSION);
    expect(contract?.document.type).toBe("CONTRACT");
    expect(contract?.versions.map((item) => item.versionNo)).toEqual([2, 1]);
  });
});
