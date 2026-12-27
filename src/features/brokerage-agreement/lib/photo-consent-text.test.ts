import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { PHOTO_CONSENT_WITHDRAWAL_TYPES, photoConsentScopeText, photoConsentTypeChoiceText } from "./photo-consent-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "BrokerageAgreement" });

describe("the texts of a photo withdrawal's type (brokerage-agreement US-7, spec section 6, UF-3)", () => {
  it("photoConsentText_eachType_lineAndChoiceUnknownSomePhotos: each type reads as a line's scope and as a choice, in the contract's order; an unknown or absent code reads Some photos", () => {
    expect(PHOTO_CONSENT_WITHDRAWAL_TYPES).toEqual(["INTERIOR", "EXTERIOR", "BOTH"]);
    expect(PHOTO_CONSENT_WITHDRAWAL_TYPES.map((code) => t(photoConsentScopeText(code)))).toEqual([
      "Interior and common areas",
      "Exterior",
      "All photos",
    ]);
    expect(PHOTO_CONSENT_WITHDRAWAL_TYPES.map((code) => t(photoConsentTypeChoiceText(code)))).toEqual([
      "Interior and common areas",
      "Exterior (front, entrance, street view)",
      "Both: no photos at all",
    ]);
    for (const code of ["VIDEO", "toString", "", null, undefined]) expect(t(photoConsentScopeText(code))).toBe("Some photos");
  });
});
