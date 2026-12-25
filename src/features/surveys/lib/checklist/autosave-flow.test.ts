import { describe, expect, it } from "vitest";

import type { ChecklistContent, ChecklistGroupPath, ChecklistView } from "../../types";
import { applyUnitChanges } from "./checklist-draft";
import { automaticPlan, bodyIsStored, type GroupAtHand, pressedPlan, type RefusedEdits, refusedEdits, type SavePlan } from "./autosave-flow";
import { A, B, C, emptyContent, ownerMeta, P1, P2, plain, siteMeta, sourced, viewOf } from "./fixtures.test-support";
import { FULL_INPUT, fullContent } from "./full-checklist.test-support";
import { contextOf } from "./correction-rule";
import { type GroupEdits, inputOfContent, unitsOfInput } from "./group-input";
import { unitKey } from "./units";

const NOTE_1 = unitKey.spaceField("dimensions", P1, "layoutNote");
const NOTE_2 = unitKey.spaceField("dimensions", P2, "layoutNote");
const AREA_1 = unitKey.spaceField("dimensions", P1, "area");
const FLOORS = "parts/totalFloors";
const ROUTE = "parts/accessRoute";
const RISK = unitKey.hazard("H1");
const RISK_2 = unitKey.hazard("H2");
const LIST = unitKey.hazardList;
const EGRESS = "safety/egress";
const TOO_LONG = "x".repeat(1001);
const NOW = { leaving: false, focused: false, codesLeft: new Map<string, string>(), refused: null };

const risk = (hazardId: string, description = "Loose rail") => ({
  hazardId,
  spaceId: null,
  previous: null,
  description,
  severity: "MINOR",
  status: "OPEN",
  statusNote: null,
  ownerReportedOn: null,
  receivedByUserId: null,
  relayBasis: null,
});

/** A group with these edits, seen by `viewer`: A made the visit. */
function at<G extends ChecklistGroupPath>(
  group: G,
  edits: GroupEdits,
  options: { view?: ChecklistView; created?: string[]; version?: number; viewer?: string } = {},
): GroupAtHand<G> {
  const view = options.view ?? viewOf(emptyContent("PARTS"), 3);
  return {
    group,
    view,
    draft: Object.keys(edits).length === 0 ? null : { version: options.version ?? view.groups?.[group]?.version ?? 0, edits, created: options.created ?? [] },
    rules: { today: "2026-10-23", arrivalDate: "2026-10-23", viewerUserId: options.viewer ?? A },
  };
}

/** The checklist after `change` was stored. */
function stored(change: (content: ChecklistContent) => void): ChecklistView {
  const content = emptyContent("PARTS");
  change(content);
  return viewOf(content, 3);
}
const withRisks = (...ids: string[]) =>
  stored((content) => {
    content.safety.hazards = { state: "VALUE", naReason: null, meta: siteMeta(), value: ids.map((id) => ({ ...risk(id), meta: siteMeta() })) } as never;
  });
const byB = siteMeta({ enteredByUserId: B, observedByUserId: B, lastSource: "MEASURED" });
/** B measured P1. */
const measuredByB = () =>
  stored((content) => {
    Object.assign(content.dimensions.spaces?.[0] ?? {}, { area: { ...sourced("VALUE", 40, "MEASURED"), meta: byB } });
  });

const sentKeys = (plan: { save: SavePlan | null }) => (plan.save === null ? null : Object.keys(plan.save.sent.edits));
type Spaces = { spaces: { layoutNote?: string | null }[] };
const spacesOf = (save: SavePlan | null) => (save?.body.content as Spaces | undefined)?.spaces ?? [];

describe("a pressed Save (survey-checklist AS-D3, U-4)", () => {
  it("pressed_unchangedDraft_isNothing", () => {
    expect(pressedPlan(at("dimensions", {}), null)).toEqual({ kind: "nothing" });
    const same = at("dimensions", { [NOTE_1]: " Two rooms " }, { view: stored((content) => Object.assign(content.dimensions.spaces?.[0] ?? {}, { layoutNote: "Two rooms" })) });
    expect(pressedPlan(same, null)).toEqual({ kind: "nothing" });
  });

  it("pressed_problem_isInvalidWithItsInput", () => {
    const plan = pressedPlan(at("dimensions", { [NOTE_1]: "Two rooms", [NOTE_2]: TOO_LONG }), null);
    expect(plan).toMatchObject({ kind: "invalid", problems: { "content.spaces.1.layoutNote": "tooLong" } });
    expect(plan.kind === "invalid" && plan.input.spaces[1].layoutNote).toBe(TOO_LONG);
  });

  it("pressed_recordedValue_asksForACorrection", () => {
    const changed = at("dimensions", { [AREA_1]: sourced("VALUE", 35, "MEASURED") }, { view: measuredByB() });
    expect(pressedPlan(changed, null)).toMatchObject({ kind: "correction", reasons: [{ unitKey: AREA_1 }] });

    const correction = { reason: "Measured again", basis: { confirmedOn: "2026-10-23", text: "Laser" } };
    const plan = pressedPlan(changed, correction);
    expect(plan).toMatchObject({ kind: "send", save: { group: "dimensions", cascade: false, body: { expectedVersion: 3, correction } } });
  });

  it("pressed_removedSpace_saysWhatItTakesAlong", () => {
    const plan = pressedPlan(at("identification", { [unitKey.space(P2)]: null }), null);
    expect(plan).toMatchObject({ kind: "send", save: { cascade: true, body: { otherGroupVersions: { dimensions: 3, terms: 3 } } } });
  });
});

describe("what goes by itself (survey-checklist AS-D2)", () => {
  it("automatic_validEdits_goWithTheVersionTheyWereTypedOn", () => {
    const plan = automaticPlan(at("dimensions", { [NOTE_1]: "Two rooms", [NOTE_2]: "Attic" }), NOW);
    expect(plan.held).toBeNull();
    expect(plan.save).toMatchObject({
      group: "dimensions",
      cascade: false,
      body: { expectedVersion: 3, correction: null },
      sent: { edits: { [NOTE_1]: "Two rooms", [NOTE_2]: "Attic" }, created: [] },
    });
    expect(spacesOf(plan.save).map((space) => space.layoutNote)).toEqual(["Two rooms", "Attic"]);
    expect(automaticPlan(at("dimensions", {}), NOW)).toEqual({ save: null, held: null });
  });

  it("automatic_oneIncompleteEntry_theOthersGo_countIs1", () => {
    const plan = automaticPlan(at("dimensions", { [NOTE_1]: "Two rooms", [AREA_1]: sourced("VALUE", null), [NOTE_2]: "Attic" }), NOW);
    expect(sentKeys(plan)).toEqual([NOTE_1, NOTE_2]);
    // Its value and its source are both missing: one entry.
    expect(plan.held).toEqual({ reason: "invalid", count: 1 });
    // The body has the stored value in its place.
    expect((plan.save?.body.content as { spaces: { area: unknown }[] }).spaces[0].area).toEqual(sourced());
  });

  it("automatic_problemWithoutAnOwner_holdsTheGroup", () => {
    // Twenty other items are stored; the edit adds another: the list is too long and no item is to blame.
    const item = (itemId: string) => ({ itemId, label: "Fan", spaceId: null, presence: "YES", source: "OBSERVED_ON_SITE", confirmedOn: null, receivedByUserId: null, relayBasis: null });
    const view = stored((content) => {
      content.amenities.otherItems = Array.from({ length: 20 }, (_, index) => ({ ...item(`X${index}`), meta: siteMeta() })) as never;
    });
    const furnishing = unitKey.spaceField("amenities", P1, "furnishing");
    const plan = automaticPlan(
      at("amenities", { [unitKey.otherItem("NEW")]: item("NEW"), [furnishing]: sourced("VALUE", "BASIC", "OBSERVED_ON_SITE") }, { view, created: [unitKey.otherItem("NEW")] }),
      NOW,
    );
    expect(plan).toMatchObject({ save: null, held: { reason: "group" } });
  });

  it("automatic_problemOfTheTenthSpace_isNotTheFirsts", () => {
    const id = (index: number) => `S${index}`;
    const space = (index: number, location: string) => ({ spaceId: id(index), code: `R${index}`, location, description: null });
    const view = stored((content) => {
      content.identification.spaces = Array.from({ length: 11 }, (_, index) => ({ ...space(index, "Floor 1"), meta: siteMeta() }));
    });
    const plan = automaticPlan(at("identification", { [unitKey.space(id(1))]: space(1, "Attic"), [unitKey.space(id(10))]: space(10, "") }, { view }), NOW);
    expect(sentKeys(plan)).toEqual([unitKey.space(id(1))]);
    expect(plan.held).toEqual({ reason: "invalid", count: 1 });
  });

  it("automatic_newUnfinishedRisk_countIs1", () => {
    const plan = automaticPlan(at("safety", { [RISK]: risk("H1", "") }, { created: [RISK] }), NOW);
    expect(plan).toEqual({ save: null, held: { reason: "invalid", count: 1 } });
  });

  it("automatic_unfinishedRisk_holdsTheRiskListOnly", () => {
    const edits = { [RISK]: risk("H1", ""), [RISK_2]: risk("H2"), [EGRESS]: plain("VALUE", "Two stairs") };
    const plan = automaticPlan(at("safety", edits, { created: [RISK, RISK_2] }), NOW);
    expect(sentKeys(plan)).toEqual([EGRESS]);
    // No list is recorded without its unfinished entry.
    expect((plan.save?.body.content as { hazards: unknown }).hazards).toEqual({ state: "UNKNOWN", value: null, naReason: null });
    expect(plan.held).toEqual({ reason: "invalid", count: 1 });
  });

  it("automatic_lastRiskRemoved_waitsForAChoice", () => {
    const view = withRisks("H1", "H2");
    const all = automaticPlan(at("safety", { [RISK]: null, [RISK_2]: null, [EGRESS]: plain("VALUE", "Two stairs") }, { view }), NOW);
    expect(sentKeys(all)).toEqual([EGRESS]);
    expect(all.held?.reason).toBe("risks");
    expect((all.save?.body.content as { hazards: { value: unknown[] } }).hazards.value).toHaveLength(2);
    // One risk is left: its removal is no statement about the property.
    expect(sentKeys(automaticPlan(at("safety", { [RISK]: null }, { view }), NOW))).toEqual([RISK]);
    // Not at a leaving moment either.
    expect(automaticPlan(at("safety", { [RISK]: null, [RISK_2]: null }, { view }), { ...NOW, leaving: true })).toMatchObject({ save: null, held: { reason: "risks" } });
  });

  it("automatic_noneSeenChosen_goes", () => {
    const chosen = { [RISK]: null, [LIST]: { state: "VALUE", naReason: null } };
    const plan = automaticPlan(at("safety", chosen, { view: withRisks("H1") }), NOW);
    expect(sentKeys(plan)).toEqual([RISK, LIST]);
    expect((plan.save?.body.content as { hazards: unknown }).hazards).toEqual({ state: "VALUE", value: [], naReason: null });
    expect(plan.held).toBeNull();
  });
});

/** A risk is stored; "None seen" is chosen, a risk added, and that risk removed again. */
function takenBack(view: ChecklistView) {
  const content = view.groups?.safety?.content;
  const storedUnits = unitsOfInput("safety", inputOfContent("safety", content, contextOf(view)));
  const none = applyUnitChanges({ edits: {}, created: [] }, [[RISK, null], [LIST, { state: "VALUE", naReason: null }]], { storedUnits, sent: null });
  const added = applyUnitChanges(none, [[RISK_2, risk("H2") as never, true]], { storedUnits, sent: null });
  return applyUnitChanges(added, [[RISK_2, null]], { storedUnits, sent: null }).edits;
}

describe("a choice for the risks that a new risk took back (survey-checklist AS-7e)", () => {
  const byOther = stored((content) => {
    content.safety.hazards = { state: "VALUE", naReason: null, meta: byB, value: [{ ...risk("H1"), meta: byB }] } as never;
  });

  it.each([
    ["noChoiceMade", () => ({ [RISK]: null })],
    ["choiceTakenBack", takenBack],
  ])("pressed_choiceTakenBack_riskRemoved_sendsTheList: %s", (_name, editsOf) => {
    const view = withRisks("H1");
    const plan = pressedPlan(at("safety", editsOf(view), { view }), null);
    expect(plan).toMatchObject({ kind: "send", input: { hazards: { state: "VALUE", value: [] } } });
    // Another person recorded the risk: the correction is asked for first.
    expect(pressedPlan(at("safety", editsOf(byOther), { view: byOther }), null).kind).toBe("correction");
  });
});

describe("a choice that a risk took back, saved by itself (survey-checklist AS-7e)", () => {
  it.each([false, true])("automatic_choiceTakenBack_riskRemoved_waitsForAChoice (leaving: %s)", (leaving) => {
    const view = withRisks("H1");
    expect(automaticPlan(at("safety", takenBack(view), { view }), { ...NOW, leaving })).toMatchObject({ save: null, held: { reason: "risks" } });
  });
});

describe("a number in a text (survey-checklist AS-D2, base spec A-11)", () => {
  const COMPLETE = "call 0900 000 000";
  const UNFINISHED = "call 0900 000 00";

  it("pressed_completeNumber_isInvalid", () => {
    const plan = pressedPlan(at("dimensions", { [NOTE_1]: COMPLETE, [NOTE_2]: "Attic" }), null);
    expect(plan).toMatchObject({ kind: "invalid", problems: { "content.spaces.0.layoutNote": "phone" } });
  });

  it("pressed_unfinishedNumber_goes", () => {
    const plan = pressedPlan(at("dimensions", { [NOTE_1]: UNFINISHED, [NOTE_2]: "Attic" }), null);
    expect(plan.kind === "send" && spacesOf(plan.save).map((space) => space.layoutNote)).toEqual([UNFINISHED, "Attic"]);
  });

  it.each([false, true])("automatic_completeNumber_isInvalid_theOthersGo: leaving %s", (leaving) => {
    const plan = automaticPlan(at("dimensions", { [NOTE_1]: COMPLETE, [NOTE_2]: "Attic" }), { ...NOW, leaving });
    expect(sentKeys(plan)).toEqual([NOTE_2]);
    expect(plan.held).toEqual({ reason: "invalid", count: 1 });
  });

  it.each([false, true])("automatic_unfinishedNumber_waits_theOthersGo: leaving %s", (leaving) => {
    const plan = automaticPlan(at("dimensions", { [NOTE_1]: UNFINISHED, [NOTE_2]: "Attic" }), { ...NOW, leaving });
    expect(sentKeys(plan)).toEqual([NOTE_2]);
    expect(spacesOf(plan.save).map((space) => space.layoutNote)).toEqual([null, "Attic"]);
    expect(plan.held).toEqual({ reason: "number", count: 1 });
  });

  it("automatic_monthWithItsYear_goes_aNumberThatBeginsLikeOne_never", () => {
    const planFor = (text: string) => automaticPlan(at("dimensions", { [NOTE_1]: text }), NOW);
    expect(sentKeys(planFor("repainted 08-2025"))).toEqual([NOTE_1]);
    expect(planFor("09.1990.1")).toEqual({ save: null, held: { reason: "number", count: 1 } });
    expect(planFor("09.1990.1234")).toEqual({ save: null, held: { reason: "invalid", count: 1 } });
    expect(pressedPlan(at("dimensions", { [NOTE_1]: "09.1990.1234" }), null).kind).toBe("invalid");
  });

  it("automatic_unfinishedNumberInAWrappedText_waits", () => {
    const plan = automaticPlan(at("safety", { [EGRESS]: plain("VALUE", UNFINISHED) }), NOW);
    expect(plan).toEqual({ save: null, held: { reason: "number", count: 1 } });
  });

  it("automatic_numberValueAndSpaceCode_areNoText", () => {
    const rent = sourced("VALUE", { amount: 900000000, currency: "VND" }, "OBSERVED_ON_SITE");
    const key = unitKey.spaceField("terms", P1, "monthlyRent");
    expect(sentKeys(automaticPlan(at("terms", { [key]: rent }), NOW))).toEqual([key]);
    const space = { spaceId: P1, code: "0900 000 00", location: "Floor 1", description: null };
    const codesLeft = new Map([[unitKey.space(P1), "0900 000 00"]]);
    expect(sentKeys(automaticPlan(at("identification", { [unitKey.space(P1)]: space }), { ...NOW, codesLeft }))).toEqual([unitKey.space(P1)]);
  });

  it("automatic_unfinishedNumberInARisk_holdsTheRiskListOnly", () => {
    const edits = { [RISK]: risk("H1", UNFINISHED), [RISK_2]: risk("H2"), [EGRESS]: plain("VALUE", "Two stairs") };
    const plan = automaticPlan(at("safety", edits, { created: [RISK, RISK_2] }), NOW);
    expect(sentKeys(plan)).toEqual([EGRESS]);
    expect(plan.held).toEqual({ reason: "number", count: 1 });
  });

  it("automatic_storedUnfinishedNumber_holdsNoOtherEntry", () => {
    // A person saved it with the button; another risk and the choice of the list say nothing about it.
    const view = stored((content) => {
      content.safety.hazards = { state: "VALUE", naReason: null, meta: siteMeta(), value: [{ ...risk("H1", UNFINISHED), meta: siteMeta() }] } as never;
    });
    const edits = { [LIST]: { state: "VALUE", naReason: null }, [RISK_2]: risk("H2") };
    const plan = automaticPlan(at("safety", edits, { view, created: [RISK_2] }), NOW);
    expect(sentKeys(plan)).toContain(RISK_2);
    expect(plan.held).toBeNull();
  });

  it("automatic_finishedEditNeedsTheOneWithANumber_holdsTheGroup", () => {
    // P2 takes the code that P1 gives up, but P1 waits: alone, P2 would be a second "P1".
    const space = (spaceId: string, code: string, location: string) => ({ spaceId, code, location, description: null });
    const edits = { [unitKey.space(P1)]: space(P1, "P9", UNFINISHED), [unitKey.space(P2)]: space(P2, "P1", "Floor 2") };
    expect(automaticPlan(at("identification", edits), NOW)).toEqual({ save: null, held: { reason: "group", count: 1 } });
  });

  it("automatic_incompleteEntryToo_isSaidFirst", () => {
    const plan = automaticPlan(at("dimensions", { [NOTE_1]: UNFINISHED, [AREA_1]: sourced("VALUE", null) }), NOW);
    expect(plan).toEqual({ save: null, held: { reason: "invalid", count: 1 } });
  });
});

describe("what waits for the person (survey-checklist AS-D5, AS-D6)", () => {
  it("automatic_correctionNeeded_waits_theOthersGo", () => {
    const plan = automaticPlan(at("dimensions", { [AREA_1]: sourced("VALUE", 35, "MEASURED"), [NOTE_2]: "Attic" }, { view: measuredByB() }), NOW);
    expect(sentKeys(plan)).toEqual([NOTE_2]);
    expect(plan.held).toEqual({ reason: "correction", count: 1 });
    expect((plan.save?.body.content as { spaces: { area: unknown }[] }).spaces[0].area).toEqual(sourced("VALUE", 40, "MEASURED"));
  });

  it("automatic_chargeOverrideOfARecordedCharge_waits", () => {
    const included = (source: string) => sourced("VALUE", { basis: "INCLUDED", amount: null, chargeUnit: null, note: null }, source);
    const view = stored((content) => {
      const water = sourced("VALUE", { basis: "INCLUDED", amount: null, chargeUnit: null, note: null }, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B });
      Object.assign(content.terms.common ?? {}, { water: { ...water, meta: ownerMeta(B, "2026-10-20", B) } });
    });
    const override = unitKey.override(P1, "water");
    const rules = unitKey.commonTerm("houseRules");
    // Its reason names the common charge, not the edit.
    const plan = automaticPlan(at("terms", { [override]: included("OBSERVED_ON_SITE"), [rules]: sourced("VALUE", "No shoes", "OBSERVED_ON_SITE") }, { view }), NOW);
    expect(sentKeys(plan)).toEqual([rules]);
    expect(plan.held).toEqual({ reason: "correction", count: 1 });
  });

  it("automatic_chargeTakenBack_waits_theOthersGo_theStoredOneStays (SV-455)", () => {
    const charge = (basis: string | null) => sourced("VALUE", { basis, amount: null, chargeUnit: null, note: null }, "OBSERVED_ON_SITE");
    const [water, rules] = [unitKey.commonTerm("water"), unitKey.commonTerm("houseRules")];
    const view = stored((content) => {
      Object.assign(content.terms.common ?? {}, { water: { ...charge("INCLUDED"), meta: siteMeta() } });
    });
    const edits = { [water]: charge(null), [rules]: sourced("VALUE", "No shoes", "OBSERVED_ON_SITE") };
    const plan = automaticPlan(at("terms", edits, { view }), NOW);
    expect(sentKeys(plan)).toEqual([rules]);
    expect(plan.held).toEqual({ reason: "invalid", count: 1 });
    expect(plan.save?.body.content).toMatchObject({ common: { water: { value: { basis: "INCLUDED" } } } });
    expect(pressedPlan(at("terms", edits, { view }), null)).toMatchObject({ kind: "invalid", problems: { "content.common.water.value.basis": "required" } });
  });

  it("automatic_removedSpaceAndChangedScope_wait_theOthersGo", () => {
    const note = "identification/generalNote";
    for (const [key, value] of [[unitKey.space(P2), null], ["identification/rentalScope", "WHOLE"]] as const) {
      const plan = automaticPlan(at("identification", { [key]: value, [note]: "Gate is red" }), NOW);
      expect(sentKeys(plan)).toEqual([note]);
      expect(plan.held).toEqual({ reason: "cascade", count: 1 });
      expect(plan.save).toMatchObject({ cascade: false, body: { content: { rentalScope: "PARTS", spaces: [{ spaceId: P1 }, { spaceId: P2 }] } } });
    }
  });

  it("automatic_leaving_neverSendsCorrectionSpaceOrScope", () => {
    const leaving = { ...NOW, leaving: true };
    expect(automaticPlan(at("dimensions", { [AREA_1]: sourced("VALUE", 35, "MEASURED") }, { view: measuredByB() }), leaving).save).toBeNull();
    expect(automaticPlan(at("identification", { [unitKey.space(P2)]: null }), leaving).save).toBeNull();
    expect(automaticPlan(at("identification", { "identification/rentalScope": "WHOLE" }), leaving).save).toBeNull();
  });

  it("automatic_otherName_waitsWhileFocused_goesAfterOrOnLeaving", () => {
    // B types what A, who made the visit, will be recorded as having seen.
    const group = at("parts", { [ROUTE]: plain("VALUE", "Front ga") }, { viewer: B });
    expect(automaticPlan(group, { ...NOW, focused: true })).toEqual({ save: null, held: { reason: "other", count: 1 } });
    expect(sentKeys(automaticPlan(group, NOW))).toEqual([ROUTE]);
    expect(sentKeys(automaticPlan(group, { ...NOW, focused: true, leaving: true }))).toEqual([ROUTE]);
  });

  it("automatic_ownSighting_goesWhileFocused", () => {
    expect(sentKeys(automaticPlan(at("parts", { [ROUTE]: plain("VALUE", "Front ga") }), { ...NOW, focused: true }))).toEqual([ROUTE]);
    // A note is the writer's own words, whoever made the visit.
    expect(sentKeys(automaticPlan(at("dimensions", { [NOTE_1]: "Two" }, { viewer: B }), { ...NOW, focused: true }))).toEqual([NOTE_1]);
  });

  it("automatic_finishedEditNeedsAnUnfinishedOne_holdsTheGroup", () => {
    // P2 takes the code that P1 gives up, but P1 has no place yet and waits: alone, P2 would be a second "P1".
    const space = (spaceId: string, code: string, location: string) => ({ spaceId, code, location, description: null });
    const edits = { [unitKey.space(P1)]: space(P1, "P9", ""), [unitKey.space(P2)]: space(P2, "P1", "Floor 2") };
    expect(automaticPlan(at("identification", edits), NOW)).toEqual({ save: null, held: { reason: "group", count: 1 } });
  });

  it("automatic_otherNameTakenAway_theRestIsCheckedAgain", () => {
    // The second space took over the code of the first, which waits: without the first change two spaces share it.
    const space = (spaceId: string, code: string) => ({ spaceId, code, location: "Floor 1", description: null });
    const edits = { [unitKey.space(P1)]: space(P1, "P9"), [unitKey.space(P2)]: space(P2, "P1") };
    const plan = automaticPlan(at("identification", edits), { ...NOW, refused: { kind: "paths", edits: { [unitKey.space(P1)]: space(P1, "P9") } } });
    expect(plan).toMatchObject({ save: null, held: { reason: "group" } });
  });
});

describe("after a refusal (survey-checklist AS-D7c)", () => {
  const edits = { [NOTE_1]: "Two rooms", [NOTE_2]: "Attic" };
  const refused = (kind: RefusedEdits["kind"], of: GroupEdits): Omit<typeof NOW, "refused"> & { refused: RefusedEdits } => ({ ...NOW, refused: { kind, edits: of } });

  it("automatic_refusedPath_waitsUntilItsValueChanges", () => {
    const gate = refused("paths", { [NOTE_1]: "Two rooms" });
    const plan = automaticPlan(at("dimensions", edits), gate);
    expect(sentKeys(plan)).toEqual([NOTE_2]);
    expect(plan.held).toEqual({ reason: "group", count: 1 });
    expect(sentKeys(automaticPlan(at("dimensions", { ...edits, [NOTE_1]: "Three rooms" }), gate))).toEqual([NOTE_1, NOTE_2]);
  });

  it("automatic_refusedCorrection_waitsAsACorrection", () => {
    const plan = automaticPlan(at("dimensions", edits), refused("correction", { [NOTE_1]: "Two rooms" }));
    expect(sentKeys(plan)).toEqual([NOTE_2]);
    expect(plan.held?.reason).toBe("correction");
  });

  it.each(["group", "final"] as const)("automatic_refusedGroup_waitsUntilAnyEditChanges: %s", (kind) => {
    const gate = refused(kind, edits);
    expect(automaticPlan(at("dimensions", edits), gate)).toMatchObject({ save: null, held: { reason: "group" } });
    // One is changed, taken back, or another one is added.
    expect(sentKeys(automaticPlan(at("dimensions", { ...edits, [NOTE_1]: "Three rooms" }), gate))).toEqual([NOTE_1, NOTE_2]);
    expect(sentKeys(automaticPlan(at("dimensions", { [NOTE_2]: "Attic" }), gate))).toEqual([NOTE_2]);
    const area = sourced("VALUE", 30, "MEASURED");
    expect(sentKeys(automaticPlan(at("dimensions", { ...edits, [AREA_1]: area }), gate))).toEqual([NOTE_1, NOTE_2, AREA_1]);
    // An entry that is still incomplete changes nothing of what would go.
    expect(automaticPlan(at("dimensions", { ...edits, [AREA_1]: sourced("VALUE", null) }), gate).save).toBeNull();
  });

  it("automatic_reasons_firstOfTheOrder", () => {
    const waits = { [AREA_1]: sourced("VALUE", 35, "MEASURED"), [NOTE_1]: "Two rooms", [NOTE_2]: TOO_LONG };
    const view = measuredByB();
    expect(automaticPlan(at("dimensions", waits, { view }), refused("paths", { [NOTE_1]: "Two rooms" })).held?.reason).toBe("correction");
    const others = { [NOTE_1]: "Two rooms", [NOTE_2]: TOO_LONG };
    expect(automaticPlan(at("dimensions", others, { view }), refused("paths", { [NOTE_1]: "Two rooms" })).held?.reason).toBe("group");
    const incompleteAndOther = { [ROUTE]: plain("VALUE", "Front ga"), [FLOORS]: sourced("VALUE", null) };
    expect(automaticPlan(at("parts", incompleteAndOther, { viewer: B }), { ...NOW, focused: true }).held).toEqual({ reason: "invalid", count: 1 });
  });

  it("automatic_olderDraft_sendsNothing", () => {
    expect(automaticPlan(at("dimensions", edits, { version: 2 }), NOW)).toEqual({ save: null, held: null });
  });

  const save = (group: ChecklistGroupPath, of: GroupEdits, view?: ChecklistView, created: string[] = []) =>
    automaticPlan(at(group, of, { view, created }), NOW).save as SavePlan;

  it("refused_namedPath_isThatEdit", () => {
    const error = { kind: "validation" as const, fieldErrors: { "content.spaces.1.layoutNote": "x" } };
    expect(refusedEdits(save("dimensions", edits), error, false)).toEqual({ kind: "paths", edits: { [NOTE_2]: "Attic" } });
    // Of a risk: the entry, not the list.
    const risks = { [LIST]: { state: "VALUE", naReason: null }, [RISK]: risk("H1"), [RISK_2]: risk("H2") };
    const named = refusedEdits(save("safety", risks, undefined, [RISK, RISK_2]), { kind: "validation", fieldErrors: { "content.hazards.value.1.description": "x" } }, false);
    expect(named).toEqual({ kind: "paths", edits: { [RISK_2]: risk("H2") } });
  });

  it("refused_noUsablePath_isTheGroup", () => {
    const sent = save("dimensions", edits);
    for (const fieldErrors of [{}, { "content.spaces": "x" }, { expectedVersion: "x" }] as Record<string, string>[]) {
      expect(refusedEdits(sent, { kind: "validation", fieldErrors }, false)).toEqual({ kind: "group", edits });
    }
    expect(refusedEdits(sent, { kind: "form" }, false)).toEqual({ kind: "group", edits });
    expect(refusedEdits(sent, { kind: "forbidden" }, false)).toEqual({ kind: "group", edits });
  });

  it("refused_correctionAsked_isACorrection", () => {
    const error = { kind: "correction-required" as const, fieldErrors: { correction: "x" } };
    expect(refusedEdits(save("dimensions", edits), error, false)).toEqual({ kind: "correction", edits });
  });

  it("refused_notAcceptedAtAll_isFinal", () => {
    expect(refusedEdits(save("dimensions", edits), { kind: "retry" }, true)).toEqual({ kind: "final", edits });
  });
});

describe("whether a read shows the body stored (survey-checklist AS-D7)", () => {
  it("bodyStored_sameContent_true_otherContent_false", () => {
    const send = (edits: GroupEdits, view?: ChecklistView) => automaticPlan(at("dimensions", edits, { view }), NOW).save as SavePlan;
    const now = (note: string | null, other: string | null = null) =>
      stored((content) => {
        Object.assign(content.dimensions.spaces?.[0] ?? {}, { layoutNote: note });
        Object.assign(content.dimensions.spaces?.[1] ?? {}, { layoutNote: other });
      });
    const sent = send({ [NOTE_1]: "Two rooms " });
    expect(bodyIsStored(sent, now("Two rooms"))).toBe(true);
    expect(bodyIsStored(sent, now("Three rooms"))).toBe(false);
    // Someone else changed another value of the group.
    expect(bodyIsStored(sent, now("Two rooms", "Attic"))).toBe(false);
  });

  it("bodyStored_anEntryTheBodyTookAway_isStillThere_false", () => {
    const sent = automaticPlan(at("safety", { [RISK]: null }, { view: withRisks("H1", "H2") }), NOW).save as SavePlan;
    expect(bodyIsStored(sent, withRisks("H2"))).toBe(true);
    expect(bodyIsStored(sent, withRisks("H1", "H2"))).toBe(false);
  });

  it("bodyStored_everyGroupOfAFullChecklist", () => {
    const view = viewOf(fullContent(), 3);
    for (const group of Object.keys(FULL_INPUT) as ChecklistGroupPath[]) {
      const save = { group, body: { expectedVersion: 3, correction: null, content: FULL_INPUT[group] }, cascade: false, sent: { edits: {}, created: [] } } as unknown as SavePlan;
      expect([group, bodyIsStored(save, view)]).toEqual([group, true]);
    }
  });
});

/** The receiver of a statement is the third person: neither the viewer nor the performer. */
describe("a statement someone else heard (survey-checklist AS-D5)", () => {
  it("automatic_heardByAnother_waitsWhileFocused", () => {
    const heard = { ...sourced("VALUE", 4, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: C, relayBasis: "Message" }) };
    expect(automaticPlan(at("parts", { [FLOORS]: heard }), { ...NOW, focused: true }).held).toEqual({ reason: "other", count: 1 });
  });
});

describe("how a statement reached the person (survey-checklist W16-45, amendment of 2026-12-24)", () => {
  const heard = (relayBasis: string | null) => sourced("VALUE", 4, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: C, relayBasis });
  const report = (relayBasis: string | null, receivedByUserId = C) => ({
    ...risk("H1"),
    status: "OWNER_REPORTED_FIXED",
    statusNote: "Welded",
    ownerReportedOn: "2026-10-20",
    receivedByUserId,
    relayBasis,
  });
  const withReport = (unit: ReturnType<typeof report>) =>
    stored((content) => {
      content.safety.hazards = { state: "VALUE", naReason: null, meta: siteMeta(), value: [{ ...unit, meta: siteMeta() }] } as never;
    });
  const longer = { description: "Loose rail on the stairs" };

  it.each([
    ["withoutAStoredText", report(null)],
    ["heardByTheViewer_storedWithAText", report("Told in the office", A)],
  ])("report_%s_anotherChangeOfTheRisk_isSaved", (_name, unit) => {
    const edits = { [RISK]: { ...unit, ...longer } };
    expect(pressedPlan(at("safety", edits, { view: withReport(unit) }), null)).toMatchObject({ kind: "send", save: { sent: { edits } } });
    const plan = automaticPlan(at("safety", edits, { view: withReport(unit) }), { ...NOW, focused: true });
    expect([plan.held, sentKeys(plan)]).toEqual([null, [RISK]]);
  });

  it("report_changedAndItsTextEmpty_isAskedForIt", () => {
    const edits = { [RISK]: { ...report(null), statusNote: "Bolted" } };
    expect(pressedPlan(at("safety", edits, { view: withReport(report("Told in the office")) }), null)).toMatchObject({
      kind: "invalid",
      problems: { "content.hazards.value.0.relayBasis": "required" },
    });
  });

  it("report_newOneSomeoneElseHeard_waitsWhileFocused_alsoForThePerformer", () => {
    const at5 = at("safety", { [RISK]: report("Message") }, { view: withRisks("H1") });
    expect(automaticPlan(at5, { ...NOW, focused: true })).toEqual({ save: null, held: { reason: "other", count: 1 } });
    expect(sentKeys(automaticPlan(at5, { ...NOW, focused: true, leaving: true }))).toEqual([RISK]);
    expect(sentKeys(automaticPlan(at5, NOW))).toEqual([RISK]);
  });

  it("ownText_changedAlone_waitsForSave_whichAsksForACorrection", () => {
    const view = stored((content) => {
      content.parts.totalFloors = { ...heard("Mess"), meta: ownerMeta(C, "2026-10-20", A) } as never;
    });
    const at2 = at("parts", { [FLOORS]: heard("Message by phone") }, { view });
    expect(automaticPlan(at2, { ...NOW, leaving: true })).toEqual({ save: null, held: { reason: "correction", count: 1 } });
    expect(pressedPlan(at2, null)).toMatchObject({ kind: "correction", reasons: [{ unitKey: FLOORS }] });

    // Emptied, the entry is not finished: it waits, and Save marks the box.
    const emptied = at("parts", { [FLOORS]: heard("") }, { view });
    expect(automaticPlan(emptied, { ...NOW, leaving: true }).save).toBeNull();
    expect(pressedPlan(emptied, null)).toMatchObject({ kind: "invalid", problems: { "content.totalFloors.relayBasis": "required" } });
  });
});

describe("an observation without an answer (survey-checklist BR-16, AS-D2)", () => {
  const ACCESS = "safety/accessRestrictions";
  const GATE = "Gate closes at 23:00";

  it("automatic_observationTakenBack_waits_theOthersGo_theStoredOneStays", () => {
    const view = stored((content) => {
      content.safety.accessRestrictions = { ...plain("VALUE", { noneObserved: false, note: GATE }), meta: siteMeta() } as never;
    });
    const plan = automaticPlan(at("safety", { [ACCESS]: plain("VALUE", { noneObserved: null, note: null }), [EGRESS]: plain("VALUE", "Two stairs") }, { view }), NOW);
    expect(plan.held).toEqual({ reason: "invalid", count: 1 });
    expect(sentKeys(plan)).toEqual([EGRESS]);
    expect(plan.save?.body.content).toMatchObject({ accessRestrictions: { value: { noneObserved: false, note: GATE } } });
  });

  it("pressed_observationTakenBack_asksForAnAnswer", () => {
    const plan = pressedPlan(at("safety", { [ACCESS]: plain("VALUE", { noneObserved: null, note: null }) }), null);
    expect(plan).toMatchObject({ kind: "invalid", problems: { "content.accessRestrictions.value.noneObserved": "required" } });
  });
});

describe("codes of spaces that were stored earlier (survey-checklist US-1 AC-3, amendment SV-445)", () => {
  const withCodes = (...codes: string[]) =>
    stored((content) => codes.forEach((code, index) => Object.assign(content.identification.spaces?.[index] ?? {}, { code })));

  it.each([
    ["Toà A", "Tòa A"],
    ["-", "01/2026/0101"],
  ])("anotherGroup_isSavedWhateverTheStoredCodesAre: %j, %j", (one, two) => {
    const group = at("dimensions", { [NOTE_1]: "Two rooms" }, { view: withCodes(one, two) });
    expect(pressedPlan(group, null)).toMatchObject({ kind: "send" });
    expect(sentKeys(automaticPlan(group, NOW))).toEqual([NOTE_1]);
  });

  it("aCode_isSentAsTyped: only the spaces around it go", () => {
    const edits = { [unitKey.space(P2)]: { spaceId: P2, code: " Nhà  Đôi ", location: "Floor 2", description: null } };
    const plan = pressedPlan(at("identification", edits), null);
    expect(plan).toMatchObject({ kind: "send", save: { body: { content: { spaces: [{ code: "P1" }, { code: "Nhà  Đôi" }] } } } });
  });
});

describe("the code rule and what was stored before it (amendment SV-445)", () => {
  const view = stored((content) => {
    Object.assign(content.identification.spaces?.[0] ?? {}, { code: "Toà A" });
    Object.assign(content.identification.spaces?.[1] ?? {}, { code: "Tòa A" });
  });
  const space = (code: string) => ({ spaceId: P2, code, location: "Floor 2", description: null });

  it("g1_waitsUntilAStoredCodeIsCorrected, by a press and by itself", () => {
    const note = at("identification", { "identification/generalNote": "Seen twice" }, { view });
    expect(pressedPlan(note, null)).toMatchObject({ kind: "invalid", problems: { "content.spaces.1.code": "duplicate" } });
    expect(automaticPlan(note, NOW)).toMatchObject({ save: null, held: { reason: "group" } });

    const corrected = { "identification/generalNote": "Seen twice", [unitKey.space(P2)]: space("Tòa B") };
    expect(pressedPlan(at("identification", corrected, { view }), null)).toMatchObject({ kind: "send" });
  });

  it("anEditOfTheFirstSpace_thatMakesTheStoredSecondOneTheDuplicate_holdsTheGroup", () => {
    const first = { spaceId: P1, code: "p2", location: "Floor 1", description: null };
    const group = at("identification", { "identification/generalNote": "Seen twice", [unitKey.space(P1)]: first });
    expect(pressedPlan(group, null)).toMatchObject({ kind: "invalid", problems: { "content.spaces.1.code": "duplicate" } });
    expect(automaticPlan(group, NOW)).toMatchObject({ save: null, held: { reason: "group" } });
  });

  it("aNewCodeThatIsRefused_waitsAlone", () => {
    const edits = { "identification/generalNote": "Seen twice", [unitKey.space(P2)]: space("p1") };
    expect(sentKeys(automaticPlan(at("identification", edits), NOW))).toEqual(["identification/generalNote"]);
    const number = { ...edits, [unitKey.space(P2)]: space("01/2026/0101") };
    expect(sentKeys(automaticPlan(at("identification", number), NOW))).toEqual(["identification/generalNote"]);
  });
});

describe("a code that is being typed (survey-checklist AS-D2, SV-445)", () => {
  const SPACE = unitKey.space(P2);
  const code = (value: string, location = "Floor") => ({ spaceId: P2, code: value, location, description: null });
  const typed = (value: string, left: [string, string][] = [], leaving = false) =>
    automaticPlan(at("identification", { [SPACE]: code(value) }), { ...NOW, leaving, codesLeft: new Map(left) });

  it.each(["101 202 303", "1-0-1-2-0-2-3-0-3", "1012023031"])("nineDigitsOrMore_waitUntilTheFieldWasLeftWithThem: %s", (value) => {
    const held = { save: null, held: { reason: "number", count: 1 } };
    expect(typed(value)).toEqual(held);
    expect(typed(value, [], true)).toEqual(held);
    expect(typed(value, [[SPACE, `${value}4`]])).toEqual(held);
    expect(typed(value, [[unitKey.space(P1), value]])).toEqual(held);
    expect(sentKeys(typed(value, [[SPACE, value]]))).toEqual([SPACE]);
  });

  it.each(["0801-0805", "P101", "101 202 30"])("fewerDigits_goAsBefore: %s", (value) => {
    expect(sentKeys(typed(value))).toEqual([SPACE]);
  });

  it("storedLongCode_doesNotHoldAnotherChangeOfItsSpace", () => {
    const content = emptyContent("PARTS");
    Object.assign(content.identification.spaces?.[1] ?? {}, { code: "101 202 303" });
    const plan = automaticPlan(at("identification", { [SPACE]: code("101 202 303", "Attic") }, { view: viewOf(content) }), NOW);
    expect(sentKeys(plan)).toEqual([SPACE]);
  });
});
