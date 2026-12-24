import { describe, expect, it } from "vitest";

import { applyUnitChanges, checklistDraftKey, writeUnanswered } from "./checklist-draft";
import { A, B, C, sourced, VISIT } from "./fixtures.test-support";
import { afterEdit, leadAddressOffer, ownerFormOffer } from "./field-offers";
import { pageNotices, showsUnsourcedReminder } from "./page-notices";
import { needsRelayBasis, receiverOptions, settleRelay, type TypedRelay, withRelayRule } from "./receiver-options";
import { scopeSwitchWarning } from "./scope-switch";
import { hasUnsavedChanges } from "./unsaved";

const FORM = {
  submittedOn: "2026-10-01",
  addressDetail: "12 Le Duan",
  provinceCode: "48",
  wardCode: "20242",
  latitude: 16.05,
  longitude: 108.2,
  monthlyAskingPrice: { amount: 14_000_000, currency: "VND", unit: "MONTH" },
  availableFrom: "2026-11-20",
};

describe("ownerFormOffer and afterEdit (spec 6.2, A-18, A-27, W16-30)", () => {
  it("offers the address in any scope, rent and available-from only in WHOLE, only with a submitted value", () => {
    expect(ownerFormOffer("address", "PARTS", FORM)).toEqual({
      addressText: "12 Le Duan",
      provinceCode: "48",
      wardCode: "20242",
      latitude: 16.05,
      longitude: 108.2,
    });
    expect(ownerFormOffer("monthlyRent", "WHOLE", FORM)).toEqual({ amount: 14_000_000, currency: "VND", unit: "MONTH" });
    expect(ownerFormOffer("availableFrom", "WHOLE", FORM)).toBe("2026-11-20");
    expect(ownerFormOffer("monthlyRent", "PARTS", FORM)).toBeNull();
    expect(ownerFormOffer("availableFrom", "PARTS", FORM)).toBeNull();
    expect(ownerFormOffer("availableFrom", null, FORM)).toBeNull();
    expect(ownerFormOffer("availableFrom", "WHOLE", { ...FORM, availableFrom: null })).toBeNull();
    expect(ownerFormOffer("monthlyRent", "WHOLE", { ...FORM, monthlyAskingPrice: null })).toBeNull();
    expect(ownerFormOffer("address", "WHOLE", null)).toBeNull();
  });

  it("clears the source when a copied owner's form value is edited", () => {
    const copied = sourced("VALUE", "2026-11-20", "OWNER_FORM");
    expect(afterEdit({ ...copied, value: "2026-11-21" })).toEqual(sourced("VALUE", "2026-11-21", null));
    const seen = sourced("VALUE", "2026-11-20", "OBSERVED_ON_SITE");
    expect(afterEdit(seen)).toBe(seen);
  });

  it("copies the lead address, as the owner's form for a WEB lead, else without a source", () => {
    const lead = { addressText: "12 Le Duan", provinceCode: "48", wardCode: "20242", latitude: 16.05, longitude: 108.2, provinceName: "Da Nang", wardName: "Hai Chau" };
    expect(leadAddressOffer({ ...VISIT, leadLocation: lead }, FORM)).toEqual({
      value: { addressText: "12 Le Duan", provinceCode: "48", wardCode: "20242", latitude: 16.05, longitude: 108.2 },
      source: "OWNER_FORM",
    });
    expect(leadAddressOffer({ ...VISIT, leadLocation: { ...lead, latitude: undefined, longitude: undefined } }, null)).toEqual({
      value: { addressText: "12 Le Duan", provinceCode: "48", wardCode: "20242", latitude: null, longitude: null },
      source: null,
    });
    expect(leadAddressOffer({ ...VISIT, leadLocation: undefined }, null)).toBeNull();
  });
});

describe("receiverOptions and needsRelayBasis (BR-21, A-25, W16-45)", () => {
  it("lists Me first, then the lead's staff, with no preselection", () => {
    expect(
      receiverOptions(
        [
          { userId: C, name: "Chi Manager" },
          { userId: A, name: "Anh Sale" },
          { userId: B, name: null },
        ],
        A,
      ),
    ).toEqual([
      { userId: A, me: true, name: "Anh Sale" },
      { userId: C, me: false, name: "Chi Manager" },
      { userId: B, me: false, name: null },
    ]);
  });

  it("asks how it reached you exactly when the user creates or changes an owner statement naming someone else", () => {
    const heardByC = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: C, relayBasis: "Call note" });
    expect(needsRelayBasis(undefined, heardByC, A)).toBe(true);
    expect(needsRelayBasis(sourced(), heardByC, A)).toBe(true);
    expect(needsRelayBasis(heardByC, heardByC, A)).toBe(false);
    expect(needsRelayBasis(heardByC, { ...heardByC, relayBasis: "Edited" }, A)).toBe(false);
    expect(needsRelayBasis(heardByC, { ...heardByC, value: 4 }, A)).toBe(true);
    expect(needsRelayBasis(sourced(), { ...heardByC, receivedByUserId: A }, A)).toBe(false);
    expect(needsRelayBasis(sourced(), sourced("VALUE", 3, "OBSERVED_ON_SITE"), A)).toBe(false);
  });

  it("applies the same to an owner fix report of a hazard", () => {
    const open = { hazardId: "H1", status: "OPEN", ownerReportedOn: null, receivedByUserId: null, relayBasis: null, statusNote: null };
    const reported = { ...open, status: "OWNER_REPORTED_FIXED", ownerReportedOn: "2026-10-24", receivedByUserId: C, statusNote: "Fixed" };
    expect(needsRelayBasis(open, reported, A)).toBe(true);
    expect(needsRelayBasis(open, { ...reported, receivedByUserId: A }, A)).toBe(false);
    expect(needsRelayBasis(reported, { ...reported, relayBasis: "x" }, A)).toBe(false);
  });
});

describe("scopeSwitchWarning (spec 6.4)", () => {
  it("warns for each switch, not for a first choice", () => {
    expect(scopeSwitchWarning("PARTS", "WHOLE")).toBe("toWhole");
    expect(scopeSwitchWarning("WHOLE", "PARTS")).toBe("toParts");
    expect(scopeSwitchWarning(null, "PARTS")).toBeNull();
    expect(scopeSwitchWarning("PARTS", "PARTS")).toBeNull();
  });
});

describe("pageNotices and showsUnsourcedReminder (BR-23, US-2 AC-4, W16-31, W16-45)", () => {
  it("shows the legal and media banners on every view and the starts-empty banner on a later visit", () => {
    expect(pageNotices({ earlier: null, photosAvailable: false, status: "DRAFT" })).toEqual({ legal: true, media: "waiting", laterVisit: null });
    expect(pageNotices({ earlier: { appointmentNo: 1, checklistNo: 1 }, photosAvailable: false, status: "DRAFT" })).toEqual({
      legal: true,
      media: "waiting",
      laterVisit: { surveyNo: 1, checklistNo: 1 },
    });
  });

  it("says submission and review come later only while the switch keeps them closed (survey-checklist submission B4)", () => {
    const base = { earlier: null, status: "DRAFT" };
    expect(pageNotices({ ...base, photosAvailable: true, unavailableReason: "SUBMISSION_NOT_AVAILABLE" }).media).toBe("laterRelease");
    expect(pageNotices({ ...base, photosAvailable: false, unavailableReason: "EVIDENCE_NOT_AVAILABLE" }).media).toBe("waiting");
  });

  it("keeps the banner when uploads are off and the checklist already has photos", () => {
    expect(pageNotices({ earlier: null, status: "DRAFT", photosAvailable: true, unavailableReason: "EVIDENCE_NOT_AVAILABLE" }).media).toBe("waiting");
  });

  it("has no photo and submission banner once submission is open: the submit panel names the gate", () => {
    const base = { earlier: null, status: "DRAFT", photosAvailable: true };
    for (const reason of ["MISSING_ITEMS", "APPOINTMENT_SCHEDULED", "PHOTOS_NOT_FINISHED", "PHOTO_LIMIT", "PHOTO_UNAVAILABLE", null]) {
      expect(pageNotices({ ...base, unavailableReason: reason }).media).toBeNull();
    }
  });

  it("has no photo and submission banner on a revision that left DRAFT, whatever the switches say", () => {
    for (const status of ["SUBMITTED", "PASSED", "NEEDS_CHANGES", "FAILED"]) {
      expect(pageNotices({ earlier: null, status, photosAvailable: true, unavailableReason: "SUBMISSION_NOT_AVAILABLE" }).media).toBeNull();
      expect(pageNotices({ earlier: null, status, photosAvailable: false }).media).toBeNull();
    }
  });

  it("reminds beside the unsourced inputs other than notes", () => {
    for (const field of ["propertyType", "fit", "rentalScope", "spaces", "accessRoute", "floor", "actualAccess", "mainSpace", "kitchen", "sharedKitchen", "occupancy", "egress", "accessRestrictions", "hazards"]) {
      expect(showsUnsourcedReminder(field), field).toBe(true);
    }
    for (const field of ["generalNote", "differenceNote", "otherPartsNote", "layoutNote", "area", "bedrooms", "monthlyRent", "observedAddress", "furnishing", "availableFrom"]) {
      expect(showsUnsourcedReminder(field), field).toBe(false);
    }
  });
});

describe("hasUnsavedChanges (the leave guard, W16-27)", () => {
  it("is true while any group draft holds edits", () => {
    const key = checklistDraftKey({ userId: A, leadId: "L", checklistId: "C", group: "terms" });
    expect(hasUnsavedChanges([])).toBe(false);
    expect(hasUnsavedChanges([""])).toBe(false);
    expect(hasUnsavedChanges(["", JSON.stringify({ version: 1, edits: { x: 1 }, created: [] })])).toBe(true);
    expect(key.form).toBe("checklist:C:terms");
  });

});

describe("withRelayRule (A-18: a changed statement the viewer heard keeps no relay basis)", () => {
  it("clears the relay basis of a changed statement or report whose receiver is the viewer", () => {
    const stored = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "A call note" });
    const changed = { ...stored, value: 4, confirmedOn: "2026-10-24" };
    expect(withRelayRule(changed, stored, B)).toEqual({ ...changed, relayBasis: null });
    const report = { hazardId: "H1", status: "OWNER_REPORTED_FIXED", ownerReportedOn: "2026-10-24", receivedByUserId: B, relayBasis: "x", statusNote: "Fixed" };
    expect(withRelayRule(report, { ...report, ownerReportedOn: "2026-10-23" }, B)).toEqual({ ...report, relayBasis: null });
  });

  it("gives back the stored unit when an edit is reverted (no edit, no correction)", () => {
    const stored = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "A call note" });
    const edited = withRelayRule({ ...stored, value: 4 }, stored, B);
    expect(edited.relayBasis).toBeNull();
    expect(withRelayRule({ ...edited, value: 3 }, stored, B)).toBe(stored);
  });

  it("relay_someoneElseHeard_putBack_givesTheStoredUnit", () => {
    const stored = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "A call note" });
    const typed = { ...withRelayRule({ ...stored, value: 4 }, stored, A), relayBasis: "Her message" };
    expect(withRelayRule(typed, stored, A)).toBe(typed);
    expect(withRelayRule({ ...typed, value: 3 }, stored, A)).toBe(stored);

    const report = { hazardId: "H1", status: "OWNER_REPORTED_FIXED", ownerReportedOn: "2026-10-24", receivedByUserId: B, relayBasis: "A call note", statusNote: "Fixed" };
    expect(withRelayRule({ ...report, relayBasis: "Her message" }, report, A)).toBe(report);
  });

  /** The edits of one unit after each other, each made of the unit on screen, as the panel makes them. */
  function editing(stored: Record<string, unknown>, viewer: string) {
    let unit: Record<string, unknown> = stored;
    let typed: TypedRelay | undefined;
    return (patch: Record<string, unknown>, storedNow = stored) => {
      // Without an edit the unit on screen is the stored one.
      const current = unit === stored ? storedNow : unit;
      ({ unit, typed } = settleRelay({ ...unit, ...patch }, storedNow, viewer, typed, { current, mine: false, inFlight: false, inConflict: false }));
      return unit;
    };
  }
  const HEARD = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "A call note" });

  it.each(["Her message", ""])("relay_throughTheStoredValue_theTypedTextComesBack (%j)", (text) => {
    const edit = editing(HEARD, A);
    edit({ value: 35 });
    edit({ relayBasis: text });
    expect(edit({ value: 3 })).toBe(HEARD);
    expect(edit({ value: 3 })).toBe(HEARD);
    expect(edit({ value: 36 })).toEqual({ ...HEARD, value: 36, relayBasis: text });
    expect(edit({ confirmedOn: "2026-10-24" })).toEqual({ ...HEARD, value: 36, confirmedOn: "2026-10-24", relayBasis: text });
  });

  it("relay_nothingTyped_opensEmpty", () => {
    const edit = editing(HEARD, A);
    edit({ value: 35 });
    expect(edit({ value: 3 })).toBe(HEARD);
    expect(edit({ value: 36 })).toEqual({ ...HEARD, value: 36, relayBasis: null });
  });

  it("relay_anotherStatementStoredMeanwhile_forgetsTheTypedText", () => {
    const edit = editing(HEARD, A);
    edit({ value: 35, relayBasis: "Her message" });
    edit({ value: 3 });
    const newer = { ...HEARD, confirmedOn: "2026-10-23", relayBasis: "A visit" };
    expect(edit({ ...newer, value: 4 }, newer)).toEqual({ ...newer, value: 4, relayBasis: null });
  });

  it("relay_anotherSourceInBetween_forgetsTheTypedText", () => {
    const edit = editing(HEARD, A);
    edit({ value: 35, relayBasis: "Her message" });
    edit({ value: 3 });
    edit({ source: "OBSERVED_ON_SITE", confirmedOn: null, receivedByUserId: null, relayBasis: null });
    expect(edit({ ...HEARD, value: 4 })).toEqual({ ...HEARD, value: 4, relayBasis: null });
  });

  it("relay_receiverChangedAndPutBack_givesTheStoredUnit", () => {
    const edit = editing(HEARD, A);
    expect(edit({ receivedByUserId: A })).toEqual({ ...HEARD, receivedByUserId: A, relayBasis: null });
    expect(edit({ receivedByUserId: B })).toBe(HEARD);
    // The text went with "Me": the box asks for it.
    expect(edit({ receivedByUserId: C })).toEqual({ ...HEARD, receivedByUserId: C, relayBasis: null });
  });

  it("relay_putBackWhileItsSaveHasNoAnswer_staysAnEditOfTheStoredUnit", () => {
    const sentEdits = { edits: { x: { ...HEARD, value: 4, relayBasis: "Her message" } }, created: [] };
    const back = withRelayRule({ ...sentEdits.edits.x, value: 3 }, HEARD, A);
    expect(applyUnitChanges(sentEdits, [["x", back]], { storedUnits: new Map([["x", HEARD]]), sent: sentEdits }).edits).toEqual({ x: HEARD });
  });

  it("relay_heardByTheViewer_keepsNone", () => {
    const edit = editing(HEARD, B);
    expect(edit({ value: 35 })).toEqual({ ...HEARD, value: 35, relayBasis: null });
    expect(edit({ value: 3 })).toBe(HEARD);
    expect(edit({ receivedByUserId: C })).toEqual({ ...HEARD, receivedByUserId: C, relayBasis: null });
  });

  it("relay_newStatementSomeoneElseHeard_keepsWhatWasTyped", () => {
    const typed = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Her message" });
    expect(withRelayRule(typed, sourced(), A)).toBe(typed);
    expect(withRelayRule(typed, undefined, A)).toBe(typed);
  });

  it("keeps an unchanged unit and a statement someone else heard as they are", () => {
    const stored = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "A call note" });
    expect(withRelayRule(stored, stored, B)).toBe(stored);
    const other = { ...stored, value: 4, receivedByUserId: C };
    expect(withRelayRule(other, stored, B)).toBe(other);
    expect(withRelayRule(null, stored, B)).toBeNull();
  });
});

describe("a save that has no answer yet (survey-checklist AS-D7b)", () => {
  it("unsaved_saveWithoutAnswer_counts", () => {
    const unanswered = writeUnanswered({
      id: "S1",
      group: "dimensions",
      body: { expectedVersion: 1, correction: null, content: { spaces: [] } },
      cascade: false,
      pressed: false,
      sent: { edits: { "dimensions/x": 1 }, created: [] },
      versions: { dimensions: 1 },
      notBefore: 0,
    });
    expect(hasUnsavedChanges(["", ""])).toBe(false);
    expect(hasUnsavedChanges(["", ""], "")).toBe(false);
    expect(hasUnsavedChanges(["", ""], unanswered)).toBe(true);
  });
});
