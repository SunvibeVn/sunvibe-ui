import { describe, expect, it } from "vitest";

import type { IntakeLandlord } from "../types";

import {
  contactBody,
  contactDiffers,
  contactProblems,
  type ContactValues,
  deadEndOf,
  otherLandlords,
  releaseBody,
  shownContact,
  showsLandlordContact,
} from "./landlord-contact-form";

const RECORD: IntakeLandlord = {
  state: "CHECKED",
  fullName: "Trần Thị Bình",
  phone: "+84905123456",
  managed: { proofId: "PR1", landlordVersion: 4, affectedProperties: 3, change: { checkersLeft: 2, leadNumbersLeft: 1 }, release: { checkersLeft: 2, leadNumbersLeft: 0 } },
};
const WAITING: IntakeLandlord = { ...RECORD, managed: { ...RECORD.managed, pendingName: "Trần T. Bình", pendingPhone: "+84905000111" } };

describe("a landlord's contact (paper owner 4.6, BR-29, E-18)", () => {
  it("contactProblems_nameAndPhone_rulesOfTheEvidence", () => {
    const rows: [ContactValues, unknown][] = [
      [{}, {}],
      [{ fullName: "Trần Bình" }, {}],
      [{ fullName: "" }, { fullName: "required" }],
      [{ fullName: "B" }, { fullName: "nameLength" }],
      [{ fullName: "Bình 2" }, { fullName: "nameDigits" }],
      [{ phone: "0905 000 222" }, {}],
      [{ phone: "123" }, { phone: "phone" }],
      // A number goes by a release alone, never by an empty field.
      [{ phone: "  " }, { phone: "required" }],
      [{ fullName: "B", phone: "1" }, { fullName: "nameLength", phone: "phone" }],
    ];
    for (const [values, wanted] of rows) expect([values, contactProblems(values, RECORD)]).toEqual([values, wanted]);
    // After a release there is no number, and a new name alone is a change too.
    expect(contactProblems({ phone: "" }, { ...RECORD, phone: null })).toEqual({});
  });

  it("contactBody_sendsWhatWasShown", () => {
    const shown = { proofId: "PR1", landlordVersion: 4, affectedProperties: 3, deadEndConfirmed: false };
    const rows: [ContactValues, IntakeLandlord, unknown][] = [
      [{ phone: " 0905000222 " }, RECORD, { ...shown, fullName: null, phone: "0905000222" }],
      [{ fullName: " Trần Bình ", phone: "+84 905 123 456" }, RECORD, { ...shown, fullName: "Trần Bình", phone: null }],
      // What waits and was not touched stays as it waits; the stored value typed again takes it back.
      [{ phone: "0905000222" }, WAITING, { ...shown, fullName: null, phone: "0905000222" }],
      [{ fullName: "Trần Thị Bình" }, WAITING, { ...shown, fullName: "Trần Thị Bình", phone: null }],
    ];
    for (const [values, landlord, wanted] of rows) expect([values, contactBody(values, landlord, false)]).toEqual([values, wanted]);
    expect(contactBody({ phone: "0905000222" }, RECORD, true).deadEndConfirmed).toBe(true);
    expect([shownContact(RECORD), shownContact(WAITING), shownContact({ ...RECORD, phone: null })]).toEqual([
      { fullName: "Trần Thị Bình", phone: "+84905123456" },
      { fullName: "Trần T. Bình", phone: "+84905000111" },
      { fullName: "Trần Thị Bình", phone: "" },
    ]);
  });

  it("contactDiffers_sameNumberInAnotherForm_isNoChange", () => {
    const rows: [ContactValues, IntakeLandlord, boolean][] = [
      [{}, RECORD, false],
      [{ fullName: " Trần Thị Bình ", phone: "0905.123.456" }, RECORD, false],
      [{ phone: "0905000222" }, RECORD, true],
      [{ phone: "0905123456" }, WAITING, true],
      [{ phone: "0905000111" }, WAITING, false],
    ];
    for (const [values, landlord, wanted] of rows) expect([values, contactDiffers(values, landlord)]).toEqual([values, wanted]);
  });

  it("releaseBody_carriesTheReason", () => {
    expect(releaseBody("  Somebody else answers now ", RECORD, true)).toEqual({
      proofId: "PR1",
      landlordVersion: 4,
      basis: "Somebody else answers now",
      affectedProperties: 3,
      deadEndConfirmed: true,
    });
  });

  it("deadEndOf_whoIsLeft_namesTheWorseOne", () => {
    const rows: [number, number, unknown][] = [
      [2, 1, null],
      [2, 0, "numbers"],
      [0, 3, "checkers"],
      [0, 0, "checkers"],
    ];
    for (const [checkersLeft, leadNumbersLeft, wanted] of rows) expect(deadEndOf({ checkersLeft, leadNumbersLeft })).toBe(wanted);
  });

  it("showsLandlordContact_whoAndWhere", () => {
    const manager = { assignee: false, manager: true, checker: true };
    // The row is not asked: one that reads as an account's can still speak for a landlord's record (4.6, 4.8).
    expect(showsLandlordContact(true, manager)).toBe(true);
    expect(showsLandlordContact(false, manager)).toBe(false);
    expect(showsLandlordContact(true, { assignee: true, manager: true, checker: false })).toBe(false);
    expect(showsLandlordContact(true, { assignee: false, manager: true, checker: false })).toBe(false);
    expect(showsLandlordContact(true, { assignee: false, manager: false })).toBe(false);
  });

  it("otherLandlords_entriesWithoutAnId_areNoChoice", () => {
    expect(otherLandlords(RECORD)).toEqual([]);
    expect(otherLandlords({ ...RECORD, managed: null })).toEqual([]);
    expect(otherLandlords({ ...RECORD, managed: { ...RECORD.managed, otherLandlords: [{ proofId: "PR0" }, {}] } })).toEqual(["PR0"]);
  });
});
