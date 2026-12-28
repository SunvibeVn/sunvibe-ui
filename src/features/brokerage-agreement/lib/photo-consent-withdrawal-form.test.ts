import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import {
  initialPhotoConsentWithdrawal,
  photoConsentWithdrawalBody,
  photoConsentWithdrawalErrors,
  photoConsentWithdrawalServerErrors,
} from "./photo-consent-withdrawal-form";
import { vietnamToday } from "./termination-form";

const t = createTranslator({ locale: "en", messages: en, namespace: "BrokerageAgreement" });

const TODAY = "2026-12-27";

const CHOSEN = {
  type: "INTERIOR",
  reportedOn: "2026-12-20",
  channel: "PHONE_CALL",
  source: "The owner called the office line.",
} as const;

describe("photo withdrawal form (brokerage-agreement E05-S9b, US-7 AC-1, S9b-D13, UF-1)", () => {
  it("photoConsentWithdrawalForm_initial_todayInVietnamNothingChosen: the date starts at today in Vietnam, already the next day in the UTC evening; nothing else is chosen", () => {
    expect(initialPhotoConsentWithdrawal(vietnamToday(new Date("2026-12-26T17:30:00Z")))).toStrictEqual({
      type: "",
      reportedOn: "2026-12-27",
      channel: "",
      source: "",
    });
  });

  it("photoConsentWithdrawalForm_errors_textPerField: each field that fails its check reads its own text; values that pass read none", () => {
    expect(photoConsentWithdrawalErrors(CHOSEN, TODAY)).toStrictEqual({});

    const errors = photoConsentWithdrawalErrors({ type: "", reportedOn: "2026-12-28", channel: "", source: "  " }, TODAY);
    expect(errors).toStrictEqual({
      type: "photoConsent.fieldErrors.type",
      reportedOn: "stop.fieldErrors.reportedOn",
      channel: "stop.fieldErrors.channel",
      source: "photoConsent.fieldErrors.source",
    });
    expect(t("photoConsent.fieldErrors.type")).toBe("Choose what the owner withdraws.");
    expect(t("stop.fieldErrors.reportedOn")).toBe("Enter a date from 1 Jan 2000 to today.");
    expect(t("stop.fieldErrors.channel")).toBe("Choose how the owner said it.");
    expect(t("photoConsent.fieldErrors.source")).toBe("Enter who reported it and how, in at most 500 characters.");

    expect(photoConsentWithdrawalErrors({ ...CHOSEN, reportedOn: "1999-12-31" }, TODAY)).toStrictEqual({
      reportedOn: "stop.fieldErrors.reportedOn",
    });
    expect(photoConsentWithdrawalErrors({ ...CHOSEN, source: "a".repeat(501) }, TODAY)).toStrictEqual({
      source: "photoConsent.fieldErrors.source",
    });
  });

  it("photoConsentWithdrawalForm_body_lineBreaksAsSpaces: the body holds the four values and nothing else, the line breaks of the source as one space each (SV-326)", () => {
    expect(photoConsentWithdrawalBody(CHOSEN)).toStrictEqual({ ...CHOSEN });
    expect(photoConsentWithdrawalBody({ ...CHOSEN, source: "\nThe owner called.\n\nThe Sale wrote it down.\r\n" })).toStrictEqual({
      ...CHOSEN,
      source: "The owner called. The Sale wrote it down.",
    });
  });

  it("photoConsentWithdrawalForm_serverErrors_byFieldElseOther: a server 400 names the form's fields; a source it refuses reads the character rule; any other field is not one of the form's", () => {
    expect(photoConsentWithdrawalServerErrors(["source"])).toEqual({ errors: { source: "stop.fieldErrors.badText" }, other: false });
    expect(photoConsentWithdrawalServerErrors(["type", "reportedOn", "channel"])).toEqual({
      errors: {
        type: "photoConsent.fieldErrors.type",
        reportedOn: "stop.fieldErrors.reportedOn",
        channel: "stop.fieldErrors.channel",
      },
      other: false,
    });
    for (const field of ["somethingElse", "toString"]) {
      expect(photoConsentWithdrawalServerErrors([field])).toEqual({ errors: {}, other: true });
    }
  });
});
