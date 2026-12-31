import { describe, expect, it } from "vitest";

import type { PaperCheckContext } from "../types";

import { OLD_CONFIRMATIONS_VERSION } from "./old-confirmations-form";
import { type AcceptanceValues, type RefusalValues, SCRIPT_VERSION } from "./paper-check-form";
import { type CheckEntries, entriesAfterAcceptance, entriesAfterRead, NO_ENTRIES } from "./paper-check-state";

const CONTEXT: PaperCheckContext = {
  proofId: "PR1",
  landlordVersion: 2,
  questionVersion: SCRIPT_VERSION,
  accepted: false,
  onCurrentIntake: true,
  gateReady: true,
  recheckDue: false,
  stopped: false,
  storedPhoneNotAccepted: false,
  documentType: "SALE_CONTRACT",
  storedPhone: "+84905123456",
  phoneDiffers: false,
  leadPhoneReason: null,
};
const OBSTACLE = { ...CONTEXT, phoneDiffers: true };
const acceptance: AcceptanceValues = {
  method: "CALL",
  contactedAt: "2026-12-26T09:05",
  leadSentBy: "LANDLORD",
  numbers: ["LEAD_PHONE"],
  nameMatchesPaper: true,
  basis: "Heard",
};
const refusal: RefusalValues = { reason: "OTHER_PERSON", leadSentBy: "STAFF", basis: "Found" };
const typed = (change: Partial<CheckEntries> = {}): CheckEntries => ({ ...entriesAfterRead(NO_ENTRIES, CONTEXT), acceptance, refusal, ...change });

describe("entriesAfterRead (paper owner PU-8, P7-D10)", () => {
  it("entriesAfterRead_sameEvidence_keepsAll", () => {
    expect(entriesAfterRead(typed(), { ...CONTEXT, version: 9 })).toEqual(typed());
  });

  it("entriesAfterRead_changedRecord_dropsTheTicks", () => {
    const next = entriesAfterRead(typed(), { ...CONTEXT, landlordVersion: 3 });
    expect(next.acceptance).toEqual({ ...acceptance, numbers: [], nameMatchesPaper: false });
    expect(next.refusal).toEqual(refusal);
  });

  it("entriesAfterRead_otherStoppedHomes_dropsTheAnswers", () => {
    const homes = (...stoppedPropertyCodes: string[]): PaperCheckContext => ({ ...CONTEXT, returnAfterWithdrawal: { ownHome: false, stoppedPropertyCodes } });
    const own: PaperCheckContext = { ...CONTEXT, returnAfterWithdrawal: { ownHome: true, stoppedPropertyCodes: [] } };
    const said = { ...acceptance, stoppedCode: "SV-1", stillWanted: true };
    const answered = (context: PaperCheckContext): CheckEntries => ({ ...entriesAfterRead(NO_ENTRIES, context), acceptance: said, refusal });
    const next = (before: PaperCheckContext, after: PaperCheckContext) => entriesAfterRead(answered(before), after).acceptance;
    // The same homes, in whatever order they come.
    expect(next(homes("SV-1", "SV-2"), { ...homes("SV-2", "SV-1"), version: 9 })).toEqual(said);
    expect(next(own, { ...own, version: 9 })).toEqual(said);
    for (const [before, after] of [[homes("SV-1", "SV-2"), homes("SV-1")], [homes("SV-1"), own], [own, CONTEXT], [homes("SV-1"), CONTEXT]]) {
      // The rest is about the call, which stays.
      expect(next(before, after)).toEqual(acceptance);
    }
    // A stop after the call: what the landlord wanted before it says nothing any more. Which home the paper is for stays.
    const later = { ...homes("SV-1"), earliestContactAfter: "2026-12-26T02:30:00Z" };
    expect(next(homes("SV-1"), later)).toEqual({ ...acceptance, stoppedCode: "SV-1" });
  });

  it("entriesAfterRead_otherEvidence_keepsNothing", () => {
    // A note is about the person whose evidence was on screen, as the call is.
    for (const after of [CONTEXT, OBSTACLE]) {
      const { acceptance: accepts, refusal: refuses, recheck } = entriesAfterRead(typed({ recheck: { ...NO_ENTRIES.recheck, outcome: "CHECKED_CONTACT", basis: "Rechecked" } }), { ...after, proofId: "PR2" });
      expect([accepts, refuses, recheck]).toEqual([NO_ENTRIES.acceptance, NO_ENTRIES.refusal, NO_ENTRIES.recheck]);
    }
    // Nor does a note stay that an obstacle had offered for the refusal.
    const offered = entriesAfterRead(typed({ refusal: { ...refusal, basis: "" } }), OBSTACLE);
    expect(entriesAfterRead(offered, { ...OBSTACLE, proofId: "PR2" }).refusal.basis).toBe("");
  });

  it("entriesAfterRead_sameEvidence_keepsEveryNote", () => {
    const recheck = { ...NO_ENTRIES.recheck, basis: "Rechecked" };
    for (const after of [{ ...CONTEXT, version: 9 }, { ...CONTEXT, landlordVersion: 3 }, { ...OBSTACLE, version: 9 }]) {
      const next = entriesAfterRead(typed({ recheck }), after);
      expect([next.acceptance.basis, next.refusal.basis, next.recheck.basis]).toEqual(["Heard", "Found", "Rechecked"]);
    }
  });

  it("entriesAfterRead_acceptedByAColleague_keepsNothing", () => {
    // Neither form is left, so nobody would see what stands in them until the evidence of the next landlord.
    const accepted = { ...CONTEXT, accepted: true };
    const next = entriesAfterRead(typed(), accepted);
    expect(next).toEqual({ ...NO_ENTRIES, about: { proofId: "PR1", landlordVersion: 2, acceptable: false } });
    expect(entriesAfterRead(next, { ...CONTEXT, proofId: "PR2" }).acceptance.basis).toBe("");
  });

  it("entriesAfterRead_oldConfirmations_stayBesideTheSameEvidence", () => {
    // That answer is stored beside accepted evidence too.
    const accountConfirmations = { questionVersion: OLD_CONFIRMATIONS_VERSION, canStop: true, endable: true };
    const oldConfirmations = { ...NO_ENTRIES.oldConfirmations, answer: "IN_DOUBT" as const, basis: "A stranger" };
    const waits = { ...CONTEXT, accountConfirmations };
    const accepted = { ...waits, accepted: true };
    for (const [before, after] of [[waits, waits], [waits, accepted], [accepted, accepted]]) {
      const entries = { ...entriesAfterRead(NO_ENTRIES, before), oldConfirmations };
      expect(entriesAfterRead(entries, after).oldConfirmations).toEqual(oldConfirmations);
      expect(entriesAfterRead(entries, { ...after, proofId: "PR2" }).oldConfirmations).toEqual(NO_ENTRIES.oldConfirmations);
    }
  });

  it("entriesAfterAcceptance_keepsTheAnswerAboutOldConfirmationsAlone", () => {
    const oldConfirmations = { ...NO_ENTRIES.oldConfirmations, basis: "A stranger" };
    const entries = typed({ oldConfirmations, recheck: { ...NO_ENTRIES.recheck, basis: "Rechecked" } });
    expect(entriesAfterAcceptance(entries)).toEqual({ ...NO_ENTRIES, oldConfirmations, about: entries.about });
  });

  it("entriesAfterRead_obstacle_offersTheNoteForTheRefusal", () => {
    const empty = { ...refusal, basis: "" };
    expect(entriesAfterRead(typed({ refusal: empty }), OBSTACLE).refusal.basis).toBe("Heard");
    // A note of its own is never written over, and one that was cleared behind the obstacle stays cleared.
    expect(entriesAfterRead(typed(), OBSTACLE).refusal.basis).toBe("Found");
    const cleared = { ...entriesAfterRead(typed(), OBSTACLE), refusal: empty };
    expect(entriesAfterRead(cleared, { ...OBSTACLE, version: 9 }).refusal.basis).toBe("");
  });

  it("entriesAfterRead_obstacleGone_takesTheUntouchedCopyBack", () => {
    // Else a later obstacle would offer old words, after the note of the acceptance was corrected.
    const offered = entriesAfterRead(typed({ refusal: { ...refusal, basis: "" } }), OBSTACLE);
    expect(entriesAfterRead(offered, CONTEXT).refusal.basis).toBe("");
    const edited = { ...offered, refusal: { ...offered.refusal, basis: "Heard, and more" } };
    expect(entriesAfterRead(edited, CONTEXT).refusal.basis).toBe("Heard, and more");
  });
});
