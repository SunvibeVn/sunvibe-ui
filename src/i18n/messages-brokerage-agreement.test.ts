import { describe, expect, it } from "vitest";

import en from "./messages/en.json";

/** Every string value under `node`, with its dotted key path from `prefix`. */
function stringLeaves(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, value]) => stringLeaves(value, prefix === "" ? key : `${prefix}.${key}`));
}

const TEXTS = stringLeaves(en.BrokerageAgreement);

/**
 * The texts of the brokerage agreement namespace (brokerage-agreement E05-S11, S11-D13, BR-19, UF-5, UF-7): the staff
 * record of the signed paper agreement is never called an online confirmation, a signature or an e-signature of the
 * owner; "online" names only the owner's own online answer on an old row.
 */
describe("BrokerageAgreement texts, the paper record (brokerage-agreement E05-S11, UF-5, UF-7)", () => {
  it("brokerageAgreementTexts_onlyOldPathSayOnline_noSignatureClaim: only the five old-path texts say online; no text claims a signature, legal validity or notarisation; no owner area is left", () => {
    expect(TEXTS.length).toBeGreaterThan(100);
    const online = TEXTS.filter(([, text]) => /online/i.test(text)).map(([key]) => key);
    expect(online.sort()).toEqual(
      [
        "answer.confirmed",
        "answer.rejected",
        "activation.oldPath",
        "history.events.OWNER_CONFIRMED",
        "history.events.OWNER_REJECTED",
      ].sort(),
    );
    expect(TEXTS.filter(([, text]) => /signature|legally valid|notari[sz]ed/i.test(text))).toEqual([]);
    expect(Object.hasOwn(en.BrokerageAgreement, "owner")).toBe(false);
  });

  it("refusalReasons_fourTypes_eachHasText: the activation refusal offers a text for each of the four reasons", () => {
    const refusal: Record<string, unknown> = en.BrokerageAgreement.activation.refusal;
    for (const type of ["DOCUMENT_DIFFERS", "SIGNER_NOT_OWNER", "RECORD_WRONG", "OWNER_DENIED"]) {
      expect(typeof refusal[type]).toBe("string");
      expect((refusal[type] as string).trim()).not.toBe("");
    }
  });
});

/** The keys of the photo permission section and its dialog (brokerage-agreement E05-S9b, spec section 6). */
const PHOTO_CONSENT_KEYS = [
  "heading",
  "intro",
  "none",
  "item",
  "source",
  "more",
  "scope.INTERIOR",
  "scope.EXTERIOR",
  "scope.BOTH",
  "scope.OTHER",
  "open",
  "dialog.title",
  "dialog.type",
  "dialog.typeOption.INTERIOR",
  "dialog.typeOption.EXTERIOR",
  "dialog.typeOption.BOTH",
  "dialog.source",
  "dialog.scopeNote",
  "dialog.submit",
  "dialog.cancel",
  "fieldErrors.type",
  "fieldErrors.source",
];

describe("BrokerageAgreement texts, the photo permission and the fee names (brokerage-agreement E05-S9b, UF-9)", () => {
  it("photoPermissionAndFeeNameTexts_say43space_neverTheOldName: every new text exists, is not blank and never says the old name; the introduction names 43space", () => {
    const section = TEXTS.filter(([key]) => key.startsWith("photoConsent."));
    expect(section.map(([key]) => key).sort()).toEqual(PHOTO_CONSENT_KEYS.map((key) => `photoConsent.${key}`).sort());

    const single = [
      "advertising.photos.exterior",
      "history.events.PHOTO_CONSENT_WITHDRAWN",
      "send.errors.feeNames",
      "activation.errors.feeNames",
    ];
    const others = TEXTS.filter(([key]) => single.includes(key));
    expect(others.map(([key]) => key).sort()).toEqual([...single].sort());

    const texts = [...section, ...others];
    expect(texts.filter(([, text]) => text.trim() === "")).toEqual([]);
    expect(texts.filter(([, text]) => /sun[\s-]?vibe/i.test(text))).toEqual([]);
    expect(Object.fromEntries(section)["photoConsent.intro"]).toContain("43space");
  });
});

describe("BrokerageAgreement texts, the landlord of a home (brokerage-agreement E05-S12, S12-D12, S12-D13, UF-3)", () => {
  it("numberToCall_namesThePageAndTheButtonOfTheRecord: the number to call names 43space, and the page and the button that show the landlord's record by their own words; neither text of the slice says the old name", () => {
    const { activation, eligibility } = en.BrokerageAgreement;
    const { page, section, landlord } = en.InventoryIntake;
    for (const words of [page.title, section.title, landlord.record.show, "43space"]) {
      expect(activation.numberToCall).toContain(words);
    }
    for (const text of [activation.numberToCall, eligibility.reasons.OWNER]) expect(text).not.toMatch(/sun[\s-]?vibe/i);
  });
});

describe("BrokerageAgreement texts, an outcome nobody knows (SV-523)", () => {
  it("unsureTexts_neverSayNothingWasSaved: they say what is not known and to look at the page; the busy text reads as everywhere else", () => {
    const { busy, unknown, unread } = en.BrokerageAgreement.unsure;
    expect(busy).toBe(en.OwnerLeads.errors.busy);
    for (const text of [unknown, unread]) {
      expect(text).toMatch(/^We could not tell whether the change was saved[.,]/);
      expect(text).toMatch(/before you try again\.$/);
      expect(text).not.toMatch(/could not be saved|was not saved/);
    }
  });
});
