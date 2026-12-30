import { describe, expect, it } from "vitest";

import type { PaperCheckContext } from "../types";

import {
  EMPTY_RECHECK,
  recheckAfterRead,
  recheckBody,
  recheckMissing,
  recheckOffer,
  type RecheckOutcome,
  recheckProblems,
  type RecheckValues,
  withOutcome,
} from "./landlord-recheck-form";
import { SCRIPT_VERSION } from "./paper-check-form";

const CONTEXT: PaperCheckContext = {
  proofId: "PR1",
  version: 9,
  landlordVersion: 5,
  accepted: true,
  recheckDue: true,
  questionVersion: SCRIPT_VERSION,
  storedName: "Trần Thị Bình",
  storedPhone: "+84905123456",
  storedPhoneNotAccepted: false,
  sameAsLeadPhone: false,
  pendingName: null,
  pendingPhone: "+84905000222",
  pendingPhoneNotAccepted: false,
  // The field beside is about the evidence, and says the other thing on purpose.
  leadPhoneUsable: false,
  recheck: { mayRecheck: true, earliestContactAfter: "2026-12-28T02:00:30Z", leadPhoneUsable: true, leadPhoneReason: null, newPhoneSameAsLeadPhone: false, evidences: null },
};
const recheck = (change: NonNullable<PaperCheckContext["recheck"]>, rest: Partial<PaperCheckContext> = {}): PaperCheckContext => ({ ...CONTEXT, ...rest, recheck: { ...CONTEXT.recheck, ...change } });
const values = (outcome: RecheckOutcome, change: Partial<RecheckValues> = {}): RecheckValues => ({
  outcome,
  method: "CALL",
  contactedAt: "2026-12-28T10:00",
  leadSentBy: "LANDLORD",
  numbers: ["LEAD_PHONE", "LANDLORD_PHONE"],
  nameMatchesPaper: true,
  basis: "Both numbers answered",
  ...change,
});
const NOW = Date.parse("2026-12-28T04:00:00Z");

describe("a check of a changed contact (paper owner 4.6, BR-29)", () => {
  it("recheckMissing_eachOutcome", () => {
    expect(recheckMissing(EMPTY_RECHECK, CONTEXT)).toEqual(["outcome"]);
    for (const outcome of ["NEW_CONTACT", "CHECKED_CONTACT"] as const) {
      expect(recheckMissing({ ...EMPTY_RECHECK, outcome }, CONTEXT)).toEqual(["method", "contactedAt", "leadSentBy", "nameMatchesPaper", "basis"]);
      expect(recheckMissing(values(outcome), CONTEXT)).toEqual([]);
      expect(recheckMissing(values(outcome, { numbers: ["LANDLORD_PHONE"] }), CONTEXT)).toEqual(["independentNumber"]);
      expect(recheckMissing(values(outcome, { numbers: ["LEAD_PHONE"] }), CONTEXT)).toEqual(["landlordNumber"]);
      expect(recheckMissing(values(outcome, { method: "IN_PERSON", numbers: [] }), CONTEXT)).toEqual([]);
      // Whether the lead's phone may serve is what the recheck says.
      expect(recheckMissing(values(outcome), recheck({ leadPhoneUsable: false }, { leadPhoneUsable: true }))).toEqual(["independentNumber"]);
    }
    expect(recheckMissing({ ...EMPTY_RECHECK, outcome: "STAFF_SENT_LEAD" }, CONTEXT)).toEqual(["basis"]);
  });

  it("recheckMissing_leadPhoneIsTheNumberAfterwards_sparesACall", () => {
    const one: Partial<RecheckValues> = { numbers: ["LEAD_PHONE"] };
    const nameAlone = { pendingName: "Trần T. Bình", pendingPhone: null };
    const rows: [string, RecheckOutcome, PaperCheckContext][] = [
      ["the old contact kept", "CHECKED_CONTACT", { ...CONTEXT, sameAsLeadPhone: true }],
      ["the name alone changed", "NEW_CONTACT", recheck({ newPhoneSameAsLeadPhone: null }, { ...nameAlone, sameAsLeadPhone: true })],
      ["a new phone", "NEW_CONTACT", recheck({ newPhoneSameAsLeadPhone: true })],
    ];
    for (const [what, outcome, context] of rows) expect([what, recheckMissing(values(outcome, one), context)]).toEqual([what, []]);
    // The two words swapped spare nothing.
    const swapped: [string, RecheckOutcome, PaperCheckContext][] = [
      ["the old contact kept", "CHECKED_CONTACT", recheck({ newPhoneSameAsLeadPhone: true })],
      ["a new phone", "NEW_CONTACT", { ...CONTEXT, sameAsLeadPhone: true }],
    ];
    for (const [what, outcome, context] of swapped) expect([what, recheckMissing(values(outcome, one), context)]).toEqual([what, ["landlordNumber"]]);
  });

  it("recheckBody_eachOutcome_onlyItsFields", () => {
    const whole = {
      proofId: "PR1",
      landlordVersion: 5,
      method: "CALL",
      contactedAt: "2026-12-28T03:00:00.000Z",
      numbersUsed: ["LEAD_PHONE", "LANDLORD_PHONE"],
      leadSentBy: "LANDLORD",
      nameMatchesPaper: true,
      questionVersion: SCRIPT_VERSION,
      basis: "Both numbers answered",
    };
    for (const outcome of ["NEW_CONTACT", "CHECKED_CONTACT"] as const) expect(recheckBody(values(outcome), CONTEXT)).toEqual({ ...whole, outcome });
    expect(recheckBody(values("NEW_CONTACT", { method: "IN_PERSON" }), CONTEXT)).not.toHaveProperty("numbersUsed");
    expect(recheckBody(values("CHECKED_CONTACT"), recheck({ leadPhoneUsable: false })).numbersUsed).toEqual(["LANDLORD_PHONE"]);
    expect(recheckBody(values("STAFF_SENT_LEAD"), CONTEXT)).toEqual({ proofId: "PR1", landlordVersion: 5, outcome: "STAFF_SENT_LEAD", basis: "Both numbers answered" });
  });

  it("recheckBody_namesTheAcceptedEvidence", () => {
    expect(recheckBody(values("NEW_CONTACT"), { ...CONTEXT, proofId: "PR7", landlordVersion: 11 })).toMatchObject({ proofId: "PR7", landlordVersion: 11 });
  });

  it("recheckValues_otherOutcome_dropsTheNumberInUse", () => {
    const next = withOutcome(values("NEW_CONTACT"), "CHECKED_CONTACT");
    // Another contact is another number and can be another name; the call itself stays.
    expect(next).toEqual(values("CHECKED_CONTACT", { numbers: ["LEAD_PHONE"], nameMatchesPaper: false }));
    const same = values("NEW_CONTACT");
    expect(withOutcome(same, "NEW_CONTACT")).toBe(same);
  });

  it("recheckProblems_callBeforeTheChange_saysTheTime", () => {
    expect(recheckProblems(values("NEW_CONTACT"), CONTEXT, NOW)).toEqual({});
    // The field has minutes, the change has seconds: a call in the same minute counts as before it.
    expect(recheckProblems(values("NEW_CONTACT", { contactedAt: "2026-12-28T09:00" }), CONTEXT, NOW)).toEqual({ contactedAt: "notAfter" });
    expect(recheckProblems(values("NEW_CONTACT", { contactedAt: "2026-12-28T12:00" }), CONTEXT, NOW)).toEqual({ contactedAt: "future" });
    expect(recheckProblems(values("STAFF_SENT_LEAD", { contactedAt: "" }), CONTEXT, NOW)).toEqual({});
    expect(recheckProblems(values("STAFF_SENT_LEAD", { basis: "Call 0905123456" }), CONTEXT, NOW)).toEqual({ basis: "phone" });
  });

  it("recheckOffer_whatWaits_leavesTheOutcomesThatWork", () => {
    const ALL = ["NEW_CONTACT", "CHECKED_CONTACT", "STAFF_SENT_LEAD"];
    const rows: [string, PaperCheckContext, string[], string[]][] = [
      ["a new phone", CONTEXT, ALL, []],
      ["a new name", { ...CONTEXT, pendingName: "Trần T. Bình", pendingPhone: null }, ALL, []],
      ["the change was taken back", { ...CONTEXT, pendingPhone: null }, ["CHECKED_CONTACT", "STAFF_SENT_LEAD"], []],
      ["the new number is staff's", { ...CONTEXT, pendingPhoneNotAccepted: true }, ["CHECKED_CONTACT", "STAFF_SENT_LEAD"], ["newPhone"]],
      ["the old number is staff's", { ...CONTEXT, storedPhoneNotAccepted: true }, ["NEW_CONTACT", "STAFF_SENT_LEAD"], ["oldPhone"]],
      ["the old one, and the name alone waits", { ...CONTEXT, pendingName: "Trần T. Bình", pendingPhone: null, storedPhoneNotAccepted: true }, ["STAFF_SENT_LEAD"], ["oldPhone"]],
      ["a release, then a number", { ...CONTEXT, storedPhone: null }, ["NEW_CONTACT", "STAFF_SENT_LEAD"], []],
      ["a release, then a name", { ...CONTEXT, storedPhone: null, pendingName: "Trần T. Bình", pendingPhone: null }, ["STAFF_SENT_LEAD"], ["noPhone"]],
      ["a release alone", { ...CONTEXT, storedPhone: null, pendingPhone: null }, ["STAFF_SENT_LEAD"], ["noPhone"]],
      ["nobody knows of the lead's phone", recheck({ leadPhoneUsable: false, leadPhoneReason: "NO_ANSWER" }), ["STAFF_SENT_LEAD"], ["noAnswer"]],
      ["other questions", { ...CONTEXT, questionVersion: "landlord-check-2027-03" }, ["STAFF_SENT_LEAD"], ["scriptChanged"]],
      // What the server did not say is no permission.
      ["nothing said of the numbers", { ...CONTEXT, pendingPhoneNotAccepted: undefined, storedPhoneNotAccepted: undefined }, ["STAFF_SENT_LEAD"], ["newPhone", "oldPhone"]],
    ];
    for (const [what, context, outcomes, obstacles] of rows) expect([what, recheckOffer(context)]).toEqual([what, { outcomes, obstacles }]);
  });

  it("recheckAfterRead_changedContact_dropsTheTicksAndKeepsTheText", () => {
    const typed = values("NEW_CONTACT");
    const about = { proofId: "PR1", landlordVersion: 5 };
    expect(recheckAfterRead(typed, about, { ...CONTEXT, version: 10 })).toEqual(typed);
    expect(recheckAfterRead(typed, about, { ...CONTEXT, landlordVersion: 6 })).toEqual({ ...typed, numbers: [], nameMatchesPaper: false });
    expect(recheckAfterRead(typed, about, { ...CONTEXT, landlordVersion: 6, pendingPhone: null })).toEqual({ ...typed, outcome: "", numbers: [], nameMatchesPaper: false });
    expect(recheckAfterRead(typed, about, { ...CONTEXT, proofId: "PR2" })).toEqual({ ...EMPTY_RECHECK, basis: typed.basis });
    expect(recheckAfterRead(typed, null, CONTEXT)).toEqual(typed);
  });
});
