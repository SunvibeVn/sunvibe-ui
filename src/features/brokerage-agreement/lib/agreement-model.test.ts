import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { BrokerageAgreementDetail } from "../types";

import { agreementAfter, agreementPath } from "./agreement-model";

const DETAIL: BrokerageAgreementDetail = {
  agreementId: "A1",
  status: "DRAFTING",
  transactionType: "LONG_TERM_RENT",
  unitId: "U1",
  unitCode: "P101",
  basisLeadId: "L1",
  createdAt: "2026-11-20T03:15:00Z",
  versions: [
    { versionNo: 2, status: "AWAITING_OWNER", startDate: "2027-02-01", endDate: "2028-01-31", createdAt: "2026-11-21T03:15:00Z" },
    { versionNo: 1, status: "DRAFT", startDate: "2027-01-01", endDate: "2027-12-31", createdAt: "2026-11-20T03:15:00Z" },
  ],
};

/** The content of a version whose answer leaves the E05-S3 fields out (brokerage-agreement S3-D14). */
const NOTHING_ENTERED = {
  advertising: null,
  interior: { key: "terms.notAnswered" },
  exterior: { key: "terms.no" },
  monthlyRent: { key: "terms.notEntered" },
  deposit: { key: "terms.notEntered" },
  minimumTerm: { key: "terms.notEntered" },
  paymentPeriod: { key: "terms.notEntered" },
  fees: { kind: "notStated" },
};

/** The fee policy of a version whose answer leaves it out: every part not entered (brokerage-agreement S4-D10). */
const noFeeEntered = (proposed: boolean) => ({
  proposed,
  payer: { key: "fee.payer.OWNER" },
  chargedWhen: { key: "fee.chargedWhen.LEASE_SIGNED" },
  formula: [{ key: "terms.notEntered" }],
  dueDays: { key: "terms.notEntered" },
  renewal: [{ key: "terms.notEntered" }],
  earlyLeaseEnd: { key: "terms.notEntered" },
  protectionDays: { key: "terms.notEntered" },
});

const http =(status: number, code: string, correlationId?: string): ApiResult<BrokerageAgreementDetail> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: [],
  ...(correlationId === undefined ? {} : { correlationId }),
});

describe("agreementAfter (brokerage-agreement E05-S2, spec section 6)", () => {
  it("agreementModel_ok_headerAndVersionsInOrder: the header and one row per version, by number", () => {
    expect(agreementAfter({ ok: true, status: 200, replayed: false, data: DETAIL })).toEqual({
      kind: "ready",
      agreement: {
        statusKey: "status.DRAFTING",
        transactionTypeKey: "transactionType.LONG_TERM_RENT",
        unitCode: "P101",
        createdAt: "2026-11-20T03:15:00Z",
        leadPath: "/workspace/owner-leads/L1",
      },
      versions: [
        {
          versionNo: 1,
          statusKey: "versionStatus.DRAFT",
          startText: "1 Jan 2027",
          endText: "31 Dec 2027",
          content: { ...NOTHING_ENTERED, proposed: true },
          fee: noFeeEntered(true),
          sentAt: null,
          answer: null,
        },
        {
          versionNo: 2,
          statusKey: "versionStatus.AWAITING_OWNER",
          startText: "1 Feb 2027",
          endText: "31 Jan 2028",
          content: { ...NOTHING_ENTERED, proposed: true },
          fee: noFeeEntered(true),
          sentAt: null,
          answer: null,
        },
      ],
      dataVersion: null,
      canEditDraft: false,
      canOpenDraft: false,
      draft: null,
    });
  });

  it("agreementModel_notFoundOrForbidden_notFound: a 404 and a 403 read as not available", () => {
    expect(agreementAfter(http(404, "NOT_FOUND", "c-1"))).toEqual({ kind: "not-found" });
    expect(agreementAfter(http(403, "FORBIDDEN", "c-2"))).toEqual({ kind: "not-found" });
  });

  it("agreementModel_otherFailure_errorWithCorrelation: any other failure offers a retry, with its support code", () => {
    expect(agreementAfter(http(500, "INTERNAL_ERROR", "c-1"))).toEqual({ kind: "error", correlationId: "c-1" });
    expect(agreementAfter({ ok: false, kind: "network" })).toStrictEqual({ kind: "error" });
  });

  it("agreementModel_sessionStates_session: the session screens answer a signed-out or unavailable session", () => {
    expect(agreementAfter({ ok: false, kind: "signed-out" })).toEqual({ kind: "session" });
    expect(agreementAfter({ ok: false, kind: "unavailable" })).toEqual({ kind: "session" });
  });

  it("agreementPath_id_workspacePath: an agreement's page is under the workspace", () => {
    expect(agreementPath("A1")).toBe("/workspace/brokerage-agreements/A1");
  });
});

describe("agreementAfter, the draft the page may edit (brokerage-agreement E05-S3, S3-D14, E05S3-P7)", () => {
  const DRAFT_VERSION = DETAIL.versions?.[1] as NonNullable<BrokerageAgreementDetail["versions"]>[number];
  const ready = (data: BrokerageAgreementDetail) => agreementAfter({ ok: true, status: 200, replayed: false, data });

  it("agreementModel_assignedSaleDraft_canEditDraft: the assigned Sale may edit the DRAFT version of a drafting agreement", () => {
    const model = ready({ ...DETAIL, versions: [DRAFT_VERSION], dataVersion: 0, viewerIsAssignedSale: true });

    expect(model).toMatchObject({ kind: "ready", dataVersion: 0, canEditDraft: true, draft: DRAFT_VERSION });
  });

  it("agreementModel_managerOrNotDraft_cannotEdit: a viewer who is not the assigned Sale, a version past its draft, a cancelled agreement and an answer without dataVersion offer no edit", () => {
    const awaiting = { ...DRAFT_VERSION, status: "AWAITING_OWNER" as const };
    const cancelled = { ...DRAFT_VERSION, status: "CANCELLED" as const };
    const answers: BrokerageAgreementDetail[] = [
      { ...DETAIL, versions: [DRAFT_VERSION], dataVersion: 0, viewerIsAssignedSale: false },
      { ...DETAIL, versions: [awaiting], dataVersion: 3, viewerIsAssignedSale: true },
      { ...DETAIL, status: "CANCELLED", versions: [cancelled], dataVersion: 4, viewerIsAssignedSale: true },
      { ...DETAIL, status: "CANCELLED", versions: [DRAFT_VERSION], dataVersion: 4, viewerIsAssignedSale: true },
      { ...DETAIL, versions: [DRAFT_VERSION], viewerIsAssignedSale: true },
    ];
    for (const answer of answers) expect(ready(answer)).toMatchObject({ kind: "ready", canEditDraft: false, draft: null });
    expect(ready(answers[1] as BrokerageAgreementDetail)).toMatchObject({ dataVersion: 3 });
    expect(ready(answers[4] as BrokerageAgreementDetail)).toMatchObject({ dataVersion: null });
  });
});

describe("agreementAfter, the fee policy and the sending of a version (brokerage-agreement E05-S4, S4-D10, S4-D15)", () => {
  const VERSION = DETAIL.versions?.[1] as NonNullable<BrokerageAgreementDetail["versions"]>[number];
  const rowOf = (version: NonNullable<BrokerageAgreementDetail["versions"]>[number]) => {
    const model = agreementAfter({ ok: true, status: 200, replayed: false, data: { ...DETAIL, versions: [version] } });
    if (model.kind !== "ready") throw new Error("expected a ready model");
    return model.versions[0];
  };

  it("agreementModel_versionStates_proposedOnlyBeforeTheOwnerAnswers: the terms and the fee policy read as proposed for a DRAFT or AWAITING_OWNER version only, from one flag", () => {
    for (const status of ["DRAFT", "AWAITING_OWNER"] as const) {
      const row = rowOf({ ...VERSION, status });
      expect(row?.content.proposed).toBe(true);
      expect(row?.fee.proposed).toBe(true);
    }
    for (const status of [
      "OWNER_CONFIRMED",
      "ACTIVATED",
      "EFFECTIVE",
      "SUPERSEDED",
      "OWNER_REJECTED",
      "LAPSED",
      "ACTIVATION_REFUSED",
      "CANCELLED",
      undefined,
    ] as const) {
      const row = rowOf({ ...VERSION, status });
      expect(row?.content.proposed).toBe(false);
      expect(row?.fee.proposed).toBe(false);
    }
  });

  it("agreementModel_sentVersion_sentAtAndFee: a sent version's row holds its sending time and its fee policy's lines", () => {
    const row = rowOf({
      ...VERSION,
      status: "AWAITING_OWNER",
      sentAt: "2026-11-17T03:15:00.123456Z",
      feePolicy: {
        payer: "OWNER",
        chargedWhen: "LEASE_SIGNED",
        formula: { type: "FIXED_AMOUNT", tiers: [], amount: 2000000, currency: "VND", freeReason: null },
        dueDays: 0,
        renewal: { type: "NOT_CHARGED", tiers: [], amount: null, currency: null, freeReason: null },
        earlyLeaseEnd: { type: "NO_REFUND", refundPercent: null, withinMonths: null },
        protectionDays: 90,
      },
    });

    expect(row?.sentAt).toBe("2026-11-17T03:15:00.123456Z");
    expect(row?.fee).toEqual({
      proposed: true,
      payer: { key: "fee.payer.OWNER" },
      chargedWhen: { key: "fee.chargedWhen.LEASE_SIGNED" },
      formula: [{ key: "fee.line.fixedAmount", values: { amount: "2,000,000" } }],
      dueDays: { key: "fee.line.dueOnSigning" },
      renewal: [{ key: "fee.formula.NOT_CHARGED" }],
      earlyLeaseEnd: { key: "fee.earlyLeaseEnd.NO_REFUND" },
      protectionDays: { key: "fee.line.protectionDays", values: { count: 90 } },
    });
    expect(rowOf({ ...VERSION, sentAt: null })?.sentAt).toBeNull();
  });
});

describe("agreementAfter, the owner's answer and a new draft (brokerage-agreement E05-S5, S5-D10, S5-D13, UF-1)", () => {
  const VERSION = DETAIL.versions?.[1] as NonNullable<BrokerageAgreementDetail["versions"]>[number];
  const SENT = { ...VERSION, sentAt: "2026-11-17T03:15:00Z", answerBy: "2026-11-24T03:15:00Z" };
  const rowOf = (version: NonNullable<BrokerageAgreementDetail["versions"]>[number]) => {
    const model = agreementAfter({ ok: true, status: 200, replayed: false, data: { ...DETAIL, versions: [version] } });
    if (model.kind !== "ready") throw new Error("expected a ready model");
    return model.versions[0];
  };
  const ready = (data: BrokerageAgreementDetail) => agreementAfter({ ok: true, status: 200, replayed: false, data });

  it("agreementModel_answerLines_perVersionState: each sent version's answer line follows its effective state and its time, none without that time", () => {
    expect(rowOf({ ...SENT, status: "AWAITING_OWNER" })?.answer).toEqual({
      kind: "awaiting",
      time: "2026-11-24T03:15:00Z",
      reasonOrNull: null,
    });
    expect(rowOf({ ...SENT, status: "OWNER_CONFIRMED", ownerAnsweredAt: "2026-11-18T01:00:00Z" })?.answer).toEqual({
      kind: "confirmed",
      time: "2026-11-18T01:00:00Z",
      reasonOrNull: null,
    });
    expect(
      rowOf({ ...SENT, status: "OWNER_REJECTED", ownerAnsweredAt: "2026-11-18T01:00:00Z", ownerRejectionReason: "The rent is too low." })
        ?.answer,
    ).toEqual({ kind: "rejected", time: "2026-11-18T01:00:00Z", reasonOrNull: "The rent is too low." });
    expect(
      rowOf({ ...SENT, status: "OWNER_REJECTED", ownerAnsweredAt: "2026-11-18T01:00:00Z", ownerRejectionReason: null })?.answer,
    ).toEqual({ kind: "rejected", time: "2026-11-18T01:00:00Z", reasonOrNull: null });
    expect(rowOf({ ...SENT, status: "LAPSED" })?.answer).toEqual({ kind: "lapsed", time: "2026-11-24T03:15:00Z", reasonOrNull: null });

    // No line for a draft, a version without the time its line names, or any other state.
    expect(rowOf({ ...VERSION, status: "DRAFT" })?.answer).toBeNull();
    expect(rowOf({ ...VERSION, status: "AWAITING_OWNER" })?.answer).toBeNull();
    expect(rowOf({ ...SENT, status: "OWNER_CONFIRMED", ownerAnsweredAt: null })?.answer).toBeNull();
    expect(rowOf({ ...SENT, status: "LAPSED", answerBy: null })?.answer).toBeNull();
    for (const status of ["ACTIVATED", "EFFECTIVE", "SUPERSEDED", "ACTIVATION_REFUSED", "CANCELLED"] as const) {
      expect(rowOf({ ...SENT, status, ownerAnsweredAt: "2026-11-18T01:00:00Z" })?.answer).toBeNull();
    }
  });

  it("agreementModel_canOpenDraft_onlyAssignedSaleWithoutPending: the assigned Sale opens a new draft of a drafting agreement with no pending version, and nobody else", () => {
    const rejected = { ...SENT, versionNo: 1, status: "OWNER_REJECTED" as const, ownerAnsweredAt: "2026-11-18T01:00:00Z" };
    const lapsed = { ...SENT, versionNo: 1, status: "LAPSED" as const };
    const base: BrokerageAgreementDetail = { ...DETAIL, status: "DRAFTING", dataVersion: 3, viewerIsAssignedSale: true };

    expect(ready({ ...base, versions: [rejected] })).toMatchObject({ kind: "ready", canOpenDraft: true, canEditDraft: false });
    expect(ready({ ...base, versions: [lapsed] })).toMatchObject({ canOpenDraft: true });
    expect(ready({ ...base, versions: [rejected, { ...lapsed, versionNo: 2 }] })).toMatchObject({ canOpenDraft: true });

    const refused: BrokerageAgreementDetail[] = [
      { ...base, versions: [rejected], viewerIsAssignedSale: false },
      { ...base, versions: [rejected], viewerIsAssignedSale: undefined },
      { ...base, versions: [rejected], status: "AWAITING_CONFIRMATION" },
      { ...base, versions: [rejected], status: "CANCELLED" },
      { ...base, versions: [rejected], dataVersion: undefined },
      ...(["DRAFT", "AWAITING_OWNER", "OWNER_CONFIRMED", "ACTIVATED"] as const).map((status) => ({
        ...base,
        versions: [rejected, { ...SENT, versionNo: 2, status }],
      })),
    ];
    for (const answer of refused) expect(ready(answer)).toMatchObject({ kind: "ready", canOpenDraft: false });
  });
});

describe("agreementAfter, the photo permission (brokerage-agreement US-7, spec section 6, UF-3)", () => {
  const ready = (data: BrokerageAgreementDetail) => agreementAfter({ ok: true, status: 200, replayed: false, data });

  it("agreementModel_photoConsent_onlyWhenTheModelAnswersOne: the key is there with a record or with the hint, and absent, not undefined, with neither", () => {
    expect(ready(DETAIL)).not.toHaveProperty("photoConsent");
    expect(ready({ ...DETAIL, photoConsentWithdrawals: [], viewerMayRecordPhotoConsentWithdrawal: false })).not.toHaveProperty("photoConsent");

    expect(ready({ ...DETAIL, viewerMayRecordPhotoConsentWithdrawal: true })).toMatchObject({
      photoConsent: { lines: [], more: false, mayRecord: true },
    });
    const record = {
      type: "BOTH",
      reportedOn: "2026-12-20",
      channel: "IN_PERSON",
      source: "Met at the unit.",
      recordedAt: "2026-12-21T03:00:00Z",
    } as const;
    expect(ready({ ...DETAIL, photoConsentWithdrawals: [record] })).toMatchObject({
      photoConsent: { lines: [{ source: "Met at the unit." }], more: false, mayRecord: false },
    });
  });
});
