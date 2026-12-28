import { describe, expect, it } from "vitest";

import type { PaperCheckContext } from "../types";

import { type AcceptanceValues, type RefusalValues, SCRIPT_VERSION } from "./paper-check-form";
import { type CheckEntries, entriesAfterRead, NO_ENTRIES } from "./paper-check-state";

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

  it("entriesAfterRead_otherEvidence_keepsTheNotesAlone", () => {
    const next = entriesAfterRead(typed(), { ...CONTEXT, proofId: "PR2" });
    expect(next.acceptance).toEqual({ ...NO_ENTRIES.acceptance, basis: "Heard" });
    expect(next.refusal).toEqual({ ...NO_ENTRIES.refusal, basis: "Found" });
    // What was heard about the old evidence is no reason to refuse the new one.
    const noNote = typed({ refusal: { ...refusal, basis: "" } });
    expect(entriesAfterRead(noNote, { ...OBSTACLE, proofId: "PR2" }).refusal.basis).toBe("");
    // Nor when it was offered for the old one before.
    expect(entriesAfterRead(entriesAfterRead(noNote, OBSTACLE), { ...OBSTACLE, proofId: "PR2" }).refusal.basis).toBe("");
  });

  it("entriesAfterRead_acceptedByAColleague_keepsNothing", () => {
    // Neither form is left, so nobody would see what stands in them until the evidence of the next landlord.
    const accepted = { ...CONTEXT, accepted: true };
    const next = entriesAfterRead(typed(), accepted);
    expect(next).toEqual({ ...NO_ENTRIES, about: { proofId: "PR1", landlordVersion: 2, acceptable: false } });
    expect(entriesAfterRead(next, { ...CONTEXT, proofId: "PR2" }).acceptance.basis).toBe("");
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
