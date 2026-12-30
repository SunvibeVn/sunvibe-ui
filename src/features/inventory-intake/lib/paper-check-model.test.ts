import { describe, expect, it } from "vitest";

import type { IntakeBlock, PaperCheckContext } from "../types";

import { SCRIPT_VERSION } from "./paper-check-form";
import { canAccept, canCancel, checkHints, laterStop, readsPaperCheck, signalRows, wrongNameHint } from "./paper-check-model";

const OPEN: PaperCheckContext = {
  proofId: "PR1",
  version: 4,
  landlordVersion: 2,
  questionVersion: SCRIPT_VERSION,
  accepted: false,
  onCurrentIntake: true,
  gateReady: true,
  recheckDue: false,
  stopped: false,
  countingRefusalUsed: false,
  storedPhoneNotAccepted: false,
  documentType: "SALE_CONTRACT",
  typedPhone: "+84905123456",
  storedPhone: "+84905123456",
  phoneDiffers: false,
  leadPhoneUsable: true,
  leadPhoneReason: null,
};
const row = (change: Partial<IntakeBlock> = {}): IntakeBlock => ({ status: "AWAITING_OWNER", ownerPath: "PAPER", ...change });

describe("paper check model (paper owner 4.4, 5.2, 7.2)", () => {
  it("readsPaperCheck_whoAndWhere", () => {
    const checker = { assignee: false, manager: true, checker: true };
    expect(readsPaperCheck({ ownerPath: "PAPER" }, checker)).toBe(true);
    for (const viewer of [{ assignee: false, manager: true }, { assignee: true, manager: true, checker: true }, { assignee: true, manager: false }]) {
      expect(readsPaperCheck({ ownerPath: "PAPER" }, viewer)).toBe(false);
    }
    for (const ownerPath of ["ACCOUNT", null, undefined] as const) expect(readsPaperCheck({ ownerPath }, checker)).toBe(false);
  });

  it("canAccept_eachObstacle_closesIt", () => {
    expect([canAccept(OPEN), checkHints(OPEN, row())]).toEqual([true, []]);
    const obstacles: [Partial<PaperCheckContext>, string[]][] = [
      [{ onCurrentIntake: false }, ["earlierIntake"]],
      [{ stopped: true }, ["stopped"]],
      [{ storedPhoneNotAccepted: true }, ["storedPhone"]],
      [{ recheckDue: true }, ["recheck"]],
      [{ gateReady: false }, ["gate"]],
      [{ documentType: "AUTHORIZATION" }, ["authorization"]],
      [{ phoneDiffers: true }, ["phoneChanged"]],
      [{ storedPhone: null }, ["phoneChanged"]],
      [{ leadPhoneUsable: false, leadPhoneReason: "NO_ANSWER" }, ["noAnswer"]],
      [{ questionVersion: "landlord-check-2027-03" }, ["scriptChanged"]],
    ];
    for (const [change, hints] of obstacles) {
      const context = { ...OPEN, ...change };
      expect([change, canAccept(context), checkHints(context, row())]).toEqual([change, false, hints]);
    }
    // The lead's phone that never counts leaves the other ways open.
    expect(canAccept({ ...OPEN, leadPhoneUsable: false, leadPhoneReason: "STAFF_PHONE" })).toBe(true);
    // What the server did not say is no permission.
    expect(canAccept({})).toBe(false);
    for (const field of ["accepted", "onCurrentIntake", "stopped", "storedPhoneNotAccepted", "recheckDue", "gateReady", "documentType", "phoneDiffers", "storedPhone", "questionVersion"] as const) {
      expect([field, canAccept({ ...OPEN, [field]: undefined })]).toEqual([field, false]);
    }
  });

  it("canAccept_newScriptVersion_opens", () => {
    expect([SCRIPT_VERSION, canAccept({ ...OPEN, questionVersion: "landlord-check-2027-01" })]).toEqual(["landlord-check-2027-01", true]);
  });

  it("canAccept_olderServerVersion_waits", () => {
    const older = { ...OPEN, questionVersion: "landlord-check-2026-12" };
    expect([canAccept(older), checkHints(older, row())]).toEqual([false, ["scriptChanged"]]);
  });

  it("laterStop_onAnotherHome_isSaidWhereItMatters", () => {
    const stop = (earliestContactAfter: string | null, latestStopOnAnyHome: string | null) => laterStop({ ...OPEN, earliestContactAfter, latestStopOnAnyHome });
    const [first, second] = ["2026-12-20T02:00:00Z", "2026-12-21T02:00:00Z"];
    expect([stop(null, second), stop(first, second)]).toEqual([second, second]);
    // A call after the first time is after the other one too.
    expect([stop(second, first), stop(first, first), stop(first, null), laterStop(OPEN)]).toEqual([null, null, null, null]);
  });

  it("checkHints_oneReasonToRefuse_isNamed", () => {
    expect(checkHints({ ...OPEN, stopped: true, storedPhone: null, phoneDiffers: true, storedPhoneNotAccepted: true }, row())).toEqual(["stopped"]);
    expect(checkHints({ ...OPEN, storedPhoneNotAccepted: true, phoneDiffers: true }, row())).toEqual(["storedPhone"]);
    // The recheck may settle which number is right, so nothing is refused for it before.
    expect(checkHints({ ...OPEN, recheckDue: true, phoneDiffers: true }, row())).toEqual(["recheck"]);
    expect(checkHints({ ...OPEN, onCurrentIntake: false, gateReady: false, recheckDue: true }, row())).toEqual(["earlierIntake"]);
    expect(checkHints({ ...OPEN, gateReady: false, documentType: "AUTHORIZATION" }, row())).toEqual(["gate", "authorization"]);
  });

  it("canAccept_boundEvidence_theTypedNumberIsNoObstacle", () => {
    const bound = { ...OPEN, boundByAnswer: true, phoneDiffers: true, typedPhone: "+84905000111" };
    expect([canAccept(bound), checkHints(bound, row())]).toEqual([true, ["bound"]]);
    expect(checkHints({ ...bound, countingRefusalUsed: true }, row())).toEqual(["bound", "refusalUsed"]);
    // Nothing else opens for it.
    const obstacles: [Partial<PaperCheckContext>, string[]][] = [
      [{ onCurrentIntake: false }, ["earlierIntake"]],
      [{ stopped: true }, ["stopped"]],
      [{ storedPhoneNotAccepted: true }, ["storedPhone"]],
      [{ recheckDue: true }, ["recheck"]],
      [{ gateReady: false }, ["gate"]],
      [{ documentType: "AUTHORIZATION" }, ["authorization"]],
      [{ leadPhoneUsable: false, leadPhoneReason: "NO_ANSWER" }, ["noAnswer"]],
      [{ questionVersion: "landlord-check-2027-03" }, ["scriptChanged"]],
    ];
    for (const [change, hints] of obstacles) {
      const context = { ...bound, ...change };
      expect([change, canAccept(context), checkHints(context, row())]).toEqual([change, false, hints]);
    }
    expect(checkHints({ ...bound, accepted: true }, row())).toEqual(["accepted"]);
    // Not said, or not so: the typed number counts as before.
    for (const boundByAnswer of [false, undefined]) {
      expect(checkHints({ ...bound, boundByAnswer }, row())).toEqual(["phoneChanged"]);
    }
  });

  it("canAccept_correction_theNumberIsNotCompared", () => {
    const correction = { ...OPEN, correction: true, phoneDiffers: true };
    expect(canAccept(correction)).toBe(true);
    expect(canAccept({ ...correction, storedPhone: null })).toBe(false);
    for (const said of [false, null, undefined]) expect(checkHints({ ...correction, correction: said }, row())).toEqual(["phoneChanged"]);
  });

  it("checkHints_correction_hasItsOwnWords", () => {
    const correction = { ...OPEN, correction: true, phoneDiffers: true };
    expect(checkHints(correction, row())).toEqual(["corrected"]);
    expect(checkHints({ ...correction, boundByAnswer: true }, row())).toEqual(["corrected"]);
    expect(checkHints({ ...correction, stopped: true }, row())).toEqual(["stopped"]);
    expect(checkHints({ ...correction, storedPhone: null }, row())).toEqual(["recheck"]);
    expect(checkHints({ ...correction, accepted: true }, row())).toEqual(["accepted"]);
  });

  it("checkHints_boundWithoutAPhone_waitsForTheContact", () => {
    for (const storedPhone of [null, undefined]) {
      const context = { ...OPEN, boundByAnswer: true, phoneDiffers: true, storedPhone };
      expect([canAccept(context), checkHints(context, row())]).toEqual([false, ["recheck"]]);
    }
  });

  it("checkHints_boundAndStopped_saysOnlyNotToCall", () => {
    const bound = { ...OPEN, boundByAnswer: true, phoneDiffers: true };
    expect(checkHints({ ...bound, stopped: true }, row())).toEqual(["stopped"]);
    // A stopped record that has no number either: one reason is named.
    expect(checkHints({ ...bound, stopped: true, storedPhone: null }, row())).toEqual(["stopped"]);
    expect(checkHints({ ...bound, storedPhoneNotAccepted: true, storedPhone: null }, row())).toEqual(["storedPhone"]);
  });

  it("checkHints_refusalUsed_isSaidBesideTheRest", () => {
    expect(checkHints({ ...OPEN, countingRefusalUsed: true }, row())).toEqual(["refusalUsed"]);
    expect(canAccept({ ...OPEN, countingRefusalUsed: true })).toBe(true);
    expect(checkHints({ ...OPEN, stopped: true, countingRefusalUsed: true }, row())).toEqual(["stopped", "refusalUsed"]);
  });

  it("canCancel_completedRow_isNotOffered", () => {
    const accepted = { ...OPEN, accepted: true, countingRefusalUsed: true };
    expect([canAccept(accepted), canCancel(accepted, row({ status: "OWNER_CONFIRMED" })), checkHints(accepted, row())]).toEqual([false, true, ["accepted"]]);
    const completed = row({ status: "COMPLETED" });
    expect([canCancel(accepted, completed), checkHints(accepted, completed)]).toEqual([false, ["acceptedForGood"]]);
    // An acceptance of an earlier intake is no part of the result that stands now.
    expect(canCancel({ ...accepted, onCurrentIntake: false }, completed)).toBe(true);
    expect([canCancel(OPEN, row()), canCancel({}, row())]).toEqual([false, false]);
    // Unless the server has said that a result was completed with it: the context does not tell.
    const earlier = { ...accepted, onCurrentIntake: false };
    expect([canCancel(earlier, row(), "PR1"), checkHints(earlier, row(), "PR1")]).toEqual([false, ["acceptedForGood"]]);
    expect([canCancel(earlier, row(), "PR0"), checkHints(earlier, row(), "PR0")]).toEqual([true, ["accepted"]]);
  });

  it("wrongNameHint_nameOfTheRecord_saysWhoCorrectsIt", () => {
    const names = (typedName: string, storedName: string, nameAfterCheck: string) =>
      wrongNameHint({ ...OPEN, typedName, storedName, nameAfterCheck, nameDiffers: typedName !== storedName });
    // An accepted record keeps its name, a new one takes the typed name; where they are equal the context does not tell.
    expect([names("Bình", "T. Bình", "T. Bình"), names("Bình", "T. Bình", "Bình"), names("Bình", "Bình", "Bình")]).toEqual(["known", "new", "unclear"]);
    expect(wrongNameHint(OPEN)).toBe("unclear");
    // The reason that fits is not offered to a checker whose refusal is used up.
    const newName = { ...OPEN, typedName: "Bình", storedName: "T. Bình", nameAfterCheck: "Bình", nameDiffers: true };
    expect(wrongNameHint({ ...newName, countingRefusalUsed: true })).toBe("newForAnother");
  });

  it("wrongNameHint_recordKnownToBeUsed_decides", () => {
    // The server says it, also where both names are the same.
    const same = { ...OPEN, typedName: "Bình", storedName: "Bình", nameAfterCheck: "Bình", nameDiffers: false };
    const hint = (change: Partial<PaperCheckContext>) => wrongNameHint({ ...same, ...change });
    expect([hint({ recordInUse: true }), hint({ recordInUse: false }), hint({ recordInUse: false, countingRefusalUsed: true })]).toEqual(["known", "new", "newForAnother"]);
    expect(hint({ recordInUse: true, countingRefusalUsed: true })).toBe("known");
    // A server that says nothing leaves the words of before.
    expect(hint({})).toBe("unclear");
  });

  it("signalRows_elevenInOrder_absentIsZero", () => {
    const rows = signalRows({ signals: { recordProofs: 3, discardedRecordsWithPhone: 1 } });
    expect(rows.map(({ key }) => key.replace("paperCheck.signals.", ""))).toEqual([
      "recordProofs",
      "recordRefusals",
      "recorderProofs",
      "recorderRefusals",
      "evidencesOnLead",
      "numbersOnLead",
      "staffPhonesRefusedOnLead",
      "otherIntakesWithFileReference",
      "otherOpenLeadsOfPhone",
      "otherOwnersOnPhone",
      "discardedRecordsWithPhone",
    ]);
    expect(rows.map(({ value }) => value)).toEqual([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  });
});
