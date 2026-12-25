import { describe, expect, it } from "vitest";

import { A, B, C, ownerMeta, sourced } from "./fixtures.test-support";
import { enteredBy, needsRelayBasis, receiverNames, settleRelay, statedAsStored, type TypedRelay } from "./receiver-options";

// "How it reached you" (survey-checklist W16-45, amendment of 2026-12-24): when the box is open, and what stands in it.
// A is the person at the page; B heard the owner, unless the test says otherwise.

const HEARD = sourced("VALUE", 3, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "A call note" });
const REPORT = {
  hazardId: "H1",
  spaceId: null,
  previous: null,
  description: "Loose rail",
  severity: "MINOR",
  status: "OWNER_REPORTED_FIXED",
  statusNote: "Fixed",
  ownerReportedOn: "2026-10-20",
  receivedByUserId: B,
  relayBasis: "A call note",
};

/** The edits of one unit after each other, each made of the unit on screen. `mine`: A entered the stored one. */
function editing(stored: Record<string, unknown>, mine: boolean, { onScreen = stored, inFlight = false, inConflict = false } = {}) {
  let unit = onScreen;
  let typed: TypedRelay | undefined;
  return (patch: Record<string, unknown>) => {
    ({ unit, typed } = settleRelay({ ...unit, ...patch }, stored, A, typed, { current: unit, mine, inFlight, inConflict }));
    return unit;
  };
}

describe("when the box is open (W16-45)", () => {
  const [MINE, OTHERS] = [true, false];

  it("enteredBy_isTheOneTheUnitNames", () => {
    expect(enteredBy(ownerMeta(B, "2026-10-20", A), A)).toBe(true);
    // Another account at the same tab did not enter it.
    expect(enteredBy(ownerMeta(B, "2026-10-20", A), C)).toBe(false);
    expect(enteredBy(undefined, A)).toBe(false);
    expect(enteredBy(null, A)).toBe(false);
  });

  it.each([
    ["statement", HEARD],
    ["fix report", REPORT],
  ])("unchanged_%s_isOpenForTheOneWhoEnteredIt", (_name, stored) => {
    expect(needsRelayBasis(stored, stored, A, MINE)).toBe(true);
    expect(needsRelayBasis(stored, stored, A, OTHERS)).toBe(false);
    // Emptied by the person: the box stays, to be filled.
    expect(needsRelayBasis(stored, { ...stored, relayBasis: "" }, A, MINE)).toBe(true);
    // Heard by the viewer, or stored without a text: there is nothing to go on with.
    expect(needsRelayBasis({ ...stored, receivedByUserId: A }, { ...stored, receivedByUserId: A }, A, MINE)).toBe(false);
    expect(needsRelayBasis({ ...stored, relayBasis: null }, { ...stored, relayBasis: null }, A, MINE)).toBe(false);
  });

  it.each([
    ["description", "Loose rail on the stairs"],
    ["severity", "IMPORTANT"],
    ["spaceId", "P1"],
    ["previous", { checklistId: "C0", hazardId: "H0" }],
  ])("risk_anotherPersonsReport_changeOf_%s_asksNothing", (field, value) => {
    expect(needsRelayBasis(REPORT, { ...REPORT, [field]: value }, A, OTHERS)).toBe(false);
  });

  it.each([
    ["ownerReportedOn", "2026-10-21"],
    ["receivedByUserId", C],
    ["statusNote", "Welded"],
  ])("risk_changeOfTheReports_%s_asks", (field, value) => {
    expect(needsRelayBasis(REPORT, { ...REPORT, [field]: value }, A, OTHERS)).toBe(true);
  });

  it("statedAsStored_comparesTheStatementAndItsText_ofARiskTheReportAlone", () => {
    expect(statedAsStored(REPORT, { ...REPORT, description: "Loose rail on the stairs", spaceId: "P1" })).toBe(true);
    expect(statedAsStored(REPORT, { ...REPORT, relayBasis: "Her message" })).toBe(false);
    expect(statedAsStored(REPORT, { ...REPORT, statusNote: "Welded" })).toBe(false);
    expect(statedAsStored(HEARD, HEARD)).toBe(true);
    expect(statedAsStored(HEARD, { ...HEARD, value: 4 })).toBe(false);
    expect(statedAsStored(undefined, HEARD)).toBe(false);
  });
});

describe("what stands in the box (W16-45)", () => {
  it("anotherPersons_firstChange_opensEmpty_andStaysAsTheyLeaveIt", () => {
    const edit = editing(HEARD, false);
    expect(edit({ value: 35 })).toEqual({ ...HEARD, value: 35, relayBasis: null });
    // The very words of the stored text, typed by the person: a later change does not take them away.
    edit({ relayBasis: "A call note" });
    expect(edit({ value: 36 })).toEqual({ ...HEARD, value: 36 });
    expect(edit({ confirmedOn: "2026-10-24" })).toEqual({ ...HEARD, value: 36, confirmedOn: "2026-10-24" });
  });

  it("anotherPersons_receiverTakenAwayFirst_opensEmpty", () => {
    const edit = editing(HEARD, false);
    edit({ receivedByUserId: null });
    expect(edit({ receivedByUserId: C })).toEqual({ ...HEARD, receivedByUserId: C, relayBasis: null });
  });

  it("anotherPersons_throughTheStoredValue_theSameWordsComeBack", () => {
    const edit = editing(HEARD, false);
    edit({ value: 35 });
    edit({ relayBasis: "A call note" });
    expect(edit({ value: 3 })).toBe(HEARD);
    expect(edit({ value: 36 })).toEqual({ ...HEARD, value: 36 });
  });

  it("own_firstChange_opensWithTheStoredText", () => {
    const edit = editing(HEARD, true);
    expect(edit({ value: 35 })).toEqual({ ...HEARD, value: 35 });
    expect(edit({ value: 3 })).toBe(HEARD);
  });

  it("own_textAlone_isAnEdit_alsoAfterTheValueWasPutBack", () => {
    const edit = editing(HEARD, true);
    expect(edit({ relayBasis: "A call note, then a visit" })).toEqual({ ...HEARD, relayBasis: "A call note, then a visit" });
    expect(edit({ value: 35 })).toEqual({ ...HEARD, value: 35, relayBasis: "A call note, then a visit" });
    expect(edit({ value: 3 })).toEqual({ ...HEARD, relayBasis: "A call note, then a visit" });
    expect(edit({ relayBasis: "A call note" })).toBe(HEARD);
  });

  it("own_textEmptiedByThePerson_staysEmpty", () => {
    const edit = editing(HEARD, true);
    expect(edit({ relayBasis: "" })).toEqual({ ...HEARD, relayBasis: "" });
    edit({ value: 35 });
    expect(edit({ value: 3 })).toEqual({ ...HEARD, relayBasis: "" });
  });

  it("own_me_emptiesTheBox_untilTheStoredReceiverIsBack", () => {
    const edit = editing(HEARD, true);
    expect(edit({ receivedByUserId: A, relayBasis: null })).toEqual({ ...HEARD, receivedByUserId: A, relayBasis: null });
    expect(edit({ receivedByUserId: C })).toEqual({ ...HEARD, receivedByUserId: C, relayBasis: null });
    // Nothing else changed and nothing typed: the stored text is back, and there is no edit.
    expect(edit({ receivedByUserId: B })).toBe(HEARD);

    edit({ receivedByUserId: A, relayBasis: null });
    edit({ value: 35 });
    expect(edit({ receivedByUserId: B })).toEqual({ ...HEARD, value: 35, relayBasis: null });
    expect(edit({ value: 3 })).toBe(HEARD);
  });

  it.each([true, false])("risk_anotherField_leavesTheReportAndItsText (own: %s)", (mine) => {
    const edit = editing(REPORT, mine);
    expect(edit({ description: "Loose rail on the stairs" })).toEqual({ ...REPORT, description: "Loose rail on the stairs" });
    expect(edit({ severity: "IMPORTANT" })).toEqual({ ...REPORT, description: "Loose rail on the stairs", severity: "IMPORTANT" });
    // The first change of the report itself empties the box, whoever the risk names.
    expect(edit({ ownerReportedOn: "2026-10-21" }).relayBasis).toBeNull();
    edit({ relayBasis: "Her message" });
    expect(edit({ statusNote: "Welded" }).relayBasis).toBe("Her message");
  });

  it("risk_reportPutBack_theOtherEditGoesWithTheStoredText", () => {
    const moved = { ...REPORT, description: "Loose rail on the stairs" };
    const others = editing(REPORT, false);
    others({ description: moved.description });
    others({ ownerReportedOn: "2026-10-21", relayBasis: "Her message" });
    expect(others({ ownerReportedOn: "2026-10-20" })).toEqual(moved);
    // They go on in the same field: their text comes back.
    expect(others({ ownerReportedOn: "2026-10-22" })).toEqual({ ...moved, ownerReportedOn: "2026-10-22", relayBasis: "Her message" });

    const own = editing(REPORT, true);
    own({ description: moved.description });
    own({ ownerReportedOn: "2026-10-21" });
    // The page had emptied the box and nothing was typed.
    expect(own({ ownerReportedOn: "2026-10-20" })).toEqual(moved);
    own({ ownerReportedOn: "2026-10-21" });
    own({ relayBasis: "Her message" });
    expect(own({ ownerReportedOn: "2026-10-20" })).toEqual({ ...moved, relayBasis: "Her message" });
  });

  it("risk_own_typedInTheBoxBefore_theFirstChangeOfTheReportKeepsIt", () => {
    const edit = editing(REPORT, true);
    edit({ relayBasis: "Her message" });
    expect(edit({ ownerReportedOn: "2026-10-21" })).toEqual({ ...REPORT, ownerReportedOn: "2026-10-21", relayBasis: "Her message" });
  });

  it.each([
    ["statement", HEARD, { value: 4 }, { value: 3 }],
    ["fix report", REPORT, { ownerReportedOn: "2026-10-21" }, { ownerReportedOn: "2026-10-20" }],
  ])("anotherPersons_%s_putBackWhileItsSaveIsOut_leavesTheirWordsOut", (_name, stored, change, back) => {
    const edit = editing(stored, false, { inFlight: true });
    edit(change);
    edit({ relayBasis: "Her message" });
    // This edit follows the save: on its answer it is a change of the person's own statement.
    expect(edit(back)).toEqual({ ...stored, relayBasis: null });
    // They go on in the same field: their text comes back.
    expect(edit(change)).toEqual({ ...stored, ...change, relayBasis: "Her message" });
    // The stored unit chosen whole (an item ticked again) holds the other person's words too.
    expect(edit(stored)).toEqual({ ...stored, relayBasis: null });
  });

  it("own_statement_putBackWhileItsSaveIsOut_keepsTheirOwnWords", () => {
    const edit = editing(HEARD, true, { inFlight: true });
    edit({ value: 4 });
    expect(edit({ value: 3 })).toBe(HEARD);
  });

  it("own_fixReport_putBackWhileItsSaveIsOut_keepsOnlyWhatTheyTyped", () => {
    const edit = editing(REPORT, true, { inFlight: true });
    edit({ ownerReportedOn: "2026-10-21" });
    // A risk may name them for another change of it, so the stored words may be someone else's.
    expect(edit({ ownerReportedOn: "2026-10-20" }).relayBasis).toBeNull();
    // Typed letter by letter up to the very words that are stored: nothing takes them away.
    edit({ relayBasis: "A call not" });
    expect(edit({ relayBasis: "A call note" }).relayBasis).toBe("A call note");
  });

  it("own_anotherSourceInBetween_opensEmpty", () => {
    const edit = editing(HEARD, true);
    edit({ source: "OBSERVED_ON_SITE", confirmedOn: null, receivedByUserId: null, relayBasis: null });
    edit({ source: "OWNER_STATED" });
    expect(edit({ confirmedOn: "2026-10-24", receivedByUserId: C })).toEqual({ ...HEARD, confirmedOn: "2026-10-24", receivedByUserId: C, relayBasis: null });
    // The stored statement again, with nothing typed: its text is back.
    expect(edit({ confirmedOn: "2026-10-20", receivedByUserId: B })).toBe(HEARD);
  });

  it("openConflict_aTextOverAnotherPersonsReport_staysWhenAnotherFieldChanges", () => {
    // B saved the same report meanwhile: the person has not chosen yet.
    const edit = editing(REPORT, false, { onScreen: { ...REPORT, relayBasis: "Her message" }, inConflict: true });
    expect(edit({ description: "Loose rail on the stairs" })).toEqual({ ...REPORT, description: "Loose rail on the stairs", relayBasis: "Her message" });
    expect(edit({ ownerReportedOn: "2026-10-21" }).relayBasis).toBe("Her message");
    // Put back: the compare view still has it, until the person chooses.
    expect(edit({ ownerReportedOn: "2026-10-20" }).relayBasis).toBe("Her message");
  });

  it("anotherPersons_chosenWholeAgain_holdsNobodysWords", () => {
    const { typed } = settleRelay(HEARD, HEARD, A, undefined, { current: null, mine: false, inFlight: false, inConflict: false });
    expect(typed).toBeUndefined();
  });

  it("risk_storedWithoutAText_aTextTypedForAnotherReport_isNotLeftBehind", () => {
    const bare = { ...REPORT, relayBasis: null };
    const edit = editing(bare, true);
    edit({ ownerReportedOn: "2026-10-21", relayBasis: "Her message" });
    // The box of the unchanged report is closed: nothing unseen stays in the edit.
    expect(edit({ ownerReportedOn: "2026-10-20" })).toBe(bare);
    expect(edit({ ownerReportedOn: "2026-10-22" }).relayBasis).toBe("Her message");
  });
});

describe("the names of receivers in the compare view (SV-465)", () => {
  const staff = [{ userId: A, name: "Anh Sale" }];
  const statement = (observedByName: string | null) => ({ ...ownerMeta(B, "2026-10-20"), observedByName });
  const report = (receivedByName: string | null) => ({ receivedByUserId: B, receivedByName });

  it.each([
    ["staff", A, [], [], "Anh Sale"],
    ["leftTheStaff_ofAStatement", B, [statement("Binh Leader")], [], "Binh Leader"],
    ["leftTheStaff_ofAReport", B, [], [report("Binh Leader")], "Binh Leader"],
    ["aStatementWithoutTheName", B, [statement(null)], [report("Binh Leader")], "Binh Leader"],
    ["aReportWithoutTheName", B, [], [report("Binh Leader"), report(null)], "Binh Leader"],
    ["unknown", C, [statement("Binh Leader")], [], null],
    ["noReceiver", null, [], [{ receivedByUserId: null, receivedByName: "Nobody" }], null],
  ])("receiverNames_%s", (_name, userId, metas, risks, name) => {
    expect(receiverNames(staff, metas, risks)(userId)).toBe(name);
  });
});
