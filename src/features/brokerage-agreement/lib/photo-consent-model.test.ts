import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { BrokerageAgreementDetail, BrokerageAgreementPhotoConsentWithdrawal } from "../types";

import { photoConsentModel } from "./photo-consent-model";
import { phraseText, type Translate } from "./version-terms-model";

const t = createTranslator({ locale: "en", messages: en, namespace: "BrokerageAgreement" }) as Translate;

const DETAIL: BrokerageAgreementDetail = { agreementId: "A1", status: "ACTIVE", versions: [] };

const INTERIOR: BrokerageAgreementPhotoConsentWithdrawal = {
  type: "INTERIOR",
  reportedOn: "2026-12-20",
  channel: "PHONE_CALL",
  source: "The owner called the office.",
  recordedAt: "2026-12-21T17:30:00.123456Z",
};
const EXTERIOR: BrokerageAgreementPhotoConsentWithdrawal = {
  type: "EXTERIOR",
  reportedOn: "2026-12-01",
  channel: "EMAIL",
  source: "Email to the assigned Sale.",
  recordedAt: "2026-12-02T03:00:00Z",
};

const linesOf = (records: BrokerageAgreementPhotoConsentWithdrawal[]) =>
  photoConsentModel({ ...DETAIL, photoConsentWithdrawals: records })?.lines.map(({ phrase, source }) => [phraseText(t, phrase), source]);

describe("photoConsentModel (brokerage-agreement US-7 AC-1, AC-4, spec section 6, UF-3)", () => {
  it("photoConsentModel_noRecordNoHint_undefined: without a record and without the hint there is nothing to show, whether the answer holds the fields or not", () => {
    expect(photoConsentModel(DETAIL)).toBeUndefined();
    expect(
      photoConsentModel({
        ...DETAIL,
        photoConsentWithdrawals: [],
        morePhotoConsentWithdrawals: false,
        viewerMayRecordPhotoConsentWithdrawal: false,
      }),
    ).toBeUndefined();
  });

  it("photoConsentModel_records_linesInTheAnswersOrder: one line per record in the answer's order, its date as a calendar date and its time in Vietnam, its source beside it", () => {
    expect(linesOf([INTERIOR, EXTERIOR])).toEqual([
      [
        "Interior and common areas withdrawn (told by a phone call on 20 Dec 2026). Recorded on 2026-12-22 00:30.",
        "The owner called the office.",
      ],
      ["Exterior withdrawn (told by email on 1 Dec 2026). Recorded on 2026-12-02 10:00.", "Email to the assigned Sale."],
    ]);
    // The order is the server's, not the browser's: the older record first stays first.
    expect(linesOf([EXTERIOR, INTERIOR])?.map(([, source]) => source)).toEqual([EXTERIOR.source, INTERIOR.source]);
    // The contract always sends both times: a record without one has no line, never a line with an empty value.
    expect(linesOf([{ ...INTERIOR, reportedOn: undefined }, { ...INTERIOR, recordedAt: undefined }, EXTERIOR])).toHaveLength(1);
  });

  it("photoConsentModel_moreAndMayRecord_asAnswered: the two flags follow the answer; an absent one reads as false", () => {
    expect(photoConsentModel({ ...DETAIL, viewerMayRecordPhotoConsentWithdrawal: true })).toEqual({ lines: [], more: false, mayRecord: true });

    const recorded = { ...DETAIL, photoConsentWithdrawals: [INTERIOR] };
    expect(photoConsentModel(recorded)).toMatchObject({ more: false, mayRecord: false });
    expect(photoConsentModel({ ...recorded, morePhotoConsentWithdrawals: true })).toMatchObject({ more: true, mayRecord: false });
    expect(photoConsentModel({ ...recorded, viewerMayRecordPhotoConsentWithdrawal: true })).toMatchObject({ more: false, mayRecord: true });
  });

  it("photoConsentModel_unknownTypeAndChannel_neverDropped: a type or a channel this UI does not know keeps its line; a blank source shows none", () => {
    const unknown = { ...INTERIOR, type: "VIDEO", channel: "FAX", source: " " } as unknown as BrokerageAgreementPhotoConsentWithdrawal;

    expect(linesOf([unknown, EXTERIOR])).toEqual([
      ["Some photos withdrawn (told by another channel on 20 Dec 2026). Recorded on 2026-12-22 00:30.", null],
      ["Exterior withdrawn (told by email on 1 Dec 2026). Recorded on 2026-12-02 10:00.", "Email to the assigned Sale."],
    ]);
  });
});
