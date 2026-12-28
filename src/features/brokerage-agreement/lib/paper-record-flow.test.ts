import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementPaperRecordRequest } from "../types";

import { submitPaperRecord } from "./paper-record-flow";

const BODY: BrokerageAgreementPaperRecordRequest = {
  statementVersion: "brokerage-paper-record-2026-12",
  document: {
    type: "CONTRACT",
    number: "HDMG-2026/014",
    signedOn: "2026-12-08",
    ownerSignatoryName: "Tran Thi B",
    sunvibeSignatoryName: "Nguyen Van A",
    sunvibeSignatoryTitle: "Director",
  },
  versions: [
    { agreementId: "A1", versionNo: 2, expectedDataVersion: 7 },
    { agreementId: "A2", versionNo: 1, expectedDataVersion: 4 },
  ],
};

const SERVER_TEXT = "server text that is never shown";

const http = (
  status: number,
  code: string,
  extra: { fields?: string[]; correlationId?: string } = {},
): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: (extra.fields ?? []).map((field) => ({ field, message: SERVER_TEXT })),
  ...(extra.correlationId === undefined ? {} : { correlationId: extra.correlationId }),
});

/** Records the document for both versions once, against an API that answers `answer`. */
async function record(answer: ApiResult<undefined>) {
  const post = vi.fn(async () => answer);
  const outcome = await submitPaperRecord(BODY, { recordPaper: post });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(BODY);
  // Neither the server's message nor a value of the body is part of an outcome (data-fetching rule, BR-17).
  const text = JSON.stringify(outcome);
  for (const value of [SERVER_TEXT, BODY.document.number, BODY.document.ownerSignatoryName, BODY.document.sunvibeSignatoryName]) {
    expect(text).not.toContain(value);
  }
  return outcome;
}

describe("submitPaperRecord (brokerage-agreement E05-S11, spec sections 4.1 and 6, UF-8)", () => {
  it("submitPaperRecord_eachCode_itsTextOrReload: each answer is read by status and code, never by message", async () => {
    expect(await record({ ok: true, status: 204, replayed: false, data: undefined })).toEqual({ kind: "recorded" });

    // The page is out of date: a reload notice.
    expect(await record(http(409, "CONCURRENT_MODIFICATION", { fields: ["versions[0].expectedDataVersion"] }))).toEqual({
      kind: "refused",
      reason: "reload",
    });
    expect(await record(http(409, "CONCURRENT_MODIFICATION"))).toEqual({ kind: "refused", reason: "reload" });
    expect(await record(http(409, "AGREEMENT_NOT_AWAITING_PAPER_RECORD", { fields: ["versions[1]"] }))).toEqual({
      kind: "refused",
      reason: "reload",
    });

    expect(await record(http(409, "AGREEMENT_STATEMENT_OUTDATED"))).toEqual({ kind: "refused", reason: "statementOutdated" });
    expect(await record(http(409, "AGREEMENT_PAPER_OWNERS_DIFFER"))).toEqual({ kind: "refused", reason: "ownersDiffer" });
    // The groups of each version in the answer's order, the versions in the order sent; an unknown group reads OTHER.
    expect(
      await record(
        http(409, "AGREEMENT_NOT_ELIGIBLE", {
          fields: ["versions[1].reasonGroups.OWNER", "versions[0].reasonGroups.UNIT", "versions[1].reasonGroups.NEW_GROUP"],
        }),
      ),
    ).toEqual({
      kind: "refused",
      reason: "notEligible",
      versions: [
        { index: 0, groupKeys: ["eligibility.reasons.UNIT"] },
        { index: 1, groupKeys: ["eligibility.reasons.OWNER", "eligibility.reasons.OTHER"] },
      ],
    });
    expect(await record(http(403, "AGREEMENT_ASSIGNEE_ONLY"))).toEqual({ kind: "refused", reason: "notAssignee" });
    expect(await record(http(404, "NOT_FOUND"))).toEqual({ kind: "refused", reason: "notFound" });
    expect(await record(http(403, "FORBIDDEN"))).toEqual({ kind: "refused", reason: "notFound" });

    // Anything else is failed, or unknown after a 5xx or none (SV-523), with its support code when it has one.
    expect(await record(http(500, "INTERNAL_ERROR", { correlationId: "corr-00000001" }))).toEqual({ kind: "unknown", read: false, correlationId: "corr-00000001" });
    expect(await record(http(409, "AGREEMENT_NOT_DRAFT"))).toStrictEqual({ kind: "failed" });
    expect(await record(http(403, "AGREEMENT_NOT_ASSIGNEE"))).toStrictEqual({ kind: "failed" });
    expect(await record({ ok: false, kind: "network" })).toStrictEqual({ kind: "unknown", read: false });
    expect(await record({ ok: false, kind: "signed-out" })).toStrictEqual({ kind: "failed" });
  });

  it("submitPaperRecord_entries_mappedToFields: a 400 on the document reads per field and one on a version names its place; any other 400 is failed", async () => {
    // A text field's entry is the character rule (the browser holds the lengths); the date's is its window; the type's is
    // the annex with a version 1.
    expect(
      await record(
        http(400, "VALIDATION_FAILED", {
          fields: ["document.number", "document.signedOn", "document.type", "document.sunvibeSignatoryTitle", "versions[1]"],
        }),
      ),
    ).toEqual({
      kind: "refused",
      reason: "fields",
      fields: {
        number: "paperRecord.errors.characters",
        signedOn: "paperRecord.errors.signedOn",
        type: "paperRecord.errors.documentType",
        sunvibeSignatoryTitle: "paperRecord.errors.characters",
      },
      invalidVersions: [1],
    });
    expect(
      await record(http(400, "VALIDATION_FAILED", { fields: ["versions[1].agreementId", "versions[0].versionNo", "versions[1].versionNo"] })),
    ).toEqual({ kind: "refused", reason: "fields", fields: {}, invalidVersions: [0, 1] });
    expect(
      await record(http(400, "VALIDATION_FAILED", { fields: ["document.ownerSignatoryName", "document.sunvibeSignatoryName"] })),
    ).toEqual({
      kind: "refused",
      reason: "fields",
      fields: { ownerSignatoryName: "paperRecord.errors.characters", sunvibeSignatoryName: "paperRecord.errors.characters" },
      invalidVersions: [],
    });

    // An entry this form cannot place: failed with the support code.
    expect(await record(http(400, "VALIDATION_FAILED", { fields: ["statementVersion"], correlationId: "corr-00000002" }))).toEqual({
      kind: "failed",
      correlationId: "corr-00000002",
    });
    expect(
      await record(http(400, "VALIDATION_FAILED", { fields: ["document.number", "versions"], correlationId: "corr-00000003" })),
    ).toEqual({ kind: "failed", correlationId: "corr-00000003" });
    // A version the request did not send.
    expect(await record(http(400, "VALIDATION_FAILED", { fields: ["versions[2].versionNo"] }))).toStrictEqual({ kind: "failed" });
    expect(await record(http(400, "VALIDATION_FAILED", { fields: ["document.color"] }))).toStrictEqual({ kind: "failed" });
    expect(await record(http(400, "VALIDATION_FAILED"))).toStrictEqual({ kind: "failed" });
    expect(await record(http(400, "MALFORMED_REQUEST", { correlationId: "corr-00000004" }))).toEqual({
      kind: "failed",
      correlationId: "corr-00000004",
    });
  });
});
