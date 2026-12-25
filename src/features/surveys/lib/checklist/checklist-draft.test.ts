import { describe, expect, it } from "vitest";
import { createTabMemory } from "@/features/lead-shared/client";

import {
  applyUnitChanges,
  checklistCorrectionKey,
  type ChecklistDraft,
  checklistDraftKey,
  CHECKLIST_DRAFT_GROUPS,
  checklistUnansweredKey,
  correctedEdits,
  correctionOutlived,
  draftAfterAnswer,
  dropChecklistDrafts,
  droppedEdits,
  dropSettledEdits,
  rebaseDraft,
  rebaseOtherDrafts,
  readChecklistDraft,
  readUnanswered,
  type SentEdits,
  withNotKept,
  type UnansweredSave,
  writeChecklistDraft,
  writeUnanswered,
} from "./checklist-draft";
import type { ChecklistGroupPath } from "../../types";
import { A, B, C, emptyContent, ownerMeta, P1, P2, plain, siteMeta, sourced, viewOf } from "./fixtures.test-support";
import { inputOfContent, toGroupInput, unitsOfInput } from "./group-input";
import { unitKey } from "./units";

describe("writeChecklistDraft and readChecklistDraft (spec 6.2 Drafts)", () => {
  it("round-trips the edits with the version they were typed on", () => {
    const edits = { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 30, "MEASURED") };
    const text = writeChecklistDraft(3, edits, []);
    expect(readChecklistDraft(text)).toEqual({ version: 3, edits, created: [] });
  });

  it("writes nothing for no edits and reads nothing from unreadable text", () => {
    expect(writeChecklistDraft(1, {}, [])).toBe("");
    expect(readChecklistDraft("")).toBeNull();
    expect(readChecklistDraft("{nope")).toBeNull();
    expect(readChecklistDraft(JSON.stringify({ version: "1", edits: {} }))).toBeNull();
  });
});

describe("rebaseDraft (spec 6.2: after a 409, a G1 removal or a scope switch)", () => {
  it("drops and lists the edits of a removed space, keeps the others", () => {
    const content = emptyContent("PARTS");
    const draft = {
      version: 1,
      created: [],
      edits: {
        [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 30, "MEASURED"),
        [unitKey.spaceField("dimensions", P2, "area")]: sourced("VALUE", 20, "MEASURED"),
      },
    };
    const rebased = rebaseDraft(draft, "dimensions", content.dimensions, { spaces: [P1], scope: "PARTS" });
    expect(rebased.edits).toEqual({ [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 30, "MEASURED") });
    expect(rebased.dropped).toEqual([unitKey.spaceField("dimensions", P2, "area")]);
  });

  it("drops the units the scope no longer allows", () => {
    const content = emptyContent("WHOLE");
    const draft = {
      version: 1,
      created: [],
      edits: {
        "condition/sharedKitchen": plain("VALUE", { result: "INSPECTED", noneObserved: true, note: null, notEnteredReason: null }),
        [unitKey.override(P1, "water")]: sourced("VALUE", { basis: "INCLUDED", amount: null, chargeUnit: null, note: null }, "OBSERVED_ON_SITE"),
      },
    };
    expect(rebaseDraft(draft, "condition", content.condition, { spaces: [P1], scope: "WHOLE" }).dropped).toEqual(["condition/sharedKitchen"]);
    expect(rebaseDraft(draft, "terms", content.terms, { spaces: [P1], scope: "WHOLE" }).dropped).toEqual([unitKey.override(P1, "water")]);
    const formRent = { [unitKey.spaceField("terms", P1, "monthlyRent")]: sourced("VALUE", { amount: 1, currency: "VND", unit: "MONTH" }, "OWNER_FORM") };
    expect(rebaseDraft({ version: 1, created: [], edits: formRent }, "terms", emptyContent().terms, { spaces: [P1, P2], scope: "PARTS" }).dropped).toEqual([
      unitKey.spaceField("terms", P1, "monthlyRent"),
    ]);
  });

  it("drops an edit of an entry someone else removed, keeps an entry the user created", () => {
    const content = emptyContent("PARTS");
    const draft = {
      version: 1,
      created: [unitKey.otherItem("NEW1")],
      edits: {
        [unitKey.otherItem("GONE")]: { itemId: "GONE", label: "Fan", spaceId: null, presence: "YES", source: "OBSERVED_ON_SITE", confirmedOn: null, receivedByUserId: null, relayBasis: null },
        [unitKey.otherItem("NEW1")]: { itemId: "NEW1", label: "Heater", spaceId: null, presence: "YES", source: "OBSERVED_ON_SITE", confirmedOn: null, receivedByUserId: null, relayBasis: null },
      },
    };
    const rebased = rebaseDraft(draft, "amenities", content.amenities, { spaces: [P1, P2], scope: "PARTS" });
    expect(Object.keys(rebased.edits)).toEqual([unitKey.otherItem("NEW1")]);
    expect(rebased.dropped).toEqual([unitKey.otherItem("GONE")]);
  });

  it("keeps the user's edits only: a body over the newer content carries what someone else saved meanwhile", () => {
    const older = emptyContent("PARTS");
    const newer = emptyContent("PARTS");
    newer.dimensions.spaces![1].area = { ...sourced("VALUE", 22, "MEASURED"), meta: siteMeta() } as never;
    const draft = { version: 1, created: [], edits: { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 30, "MEASURED") } };
    expect(older.dimensions.spaces![1].area).toEqual(sourced());
    const rebased = rebaseDraft(draft, "dimensions", newer.dimensions, { spaces: [P1, P2], scope: "PARTS" });
    const body = toGroupInput("dimensions", newer.dimensions, rebased.edits, { spaces: [P1, P2], scope: "PARTS" });
    expect(body.spaces[0].area).toEqual(sourced("VALUE", 30, "MEASURED"));
    expect(body.spaces[1].area).toEqual(sourced("VALUE", 22, "MEASURED"));
  });

  it("silently drops an edit the newer content already holds", () => {
    const newer = emptyContent("PARTS");
    newer.parts.accessRoute = { ...plain("VALUE", "Lane"), meta: siteMeta() } as never;
    const draft = { version: 1, created: [], edits: { "parts/accessRoute": plain("VALUE", "Lane") } };
    expect(rebaseDraft(draft, "parts", newer.parts, { spaces: [P1, P2], scope: "PARTS" })).toEqual({ edits: {}, dropped: [] });
  });
});

describe("a statement that the newer content holds already (survey-checklist A-18, W16-45)", () => {
  const heardByB = { confirmedOn: "2026-10-20", receivedByUserId: B };
  const HOUSE_RULES = unitKey.commonTerm("houseRules");
  const BED = unitKey.sharedItem("BED");
  const HAZARD = unitKey.hazard("H1");
  const PARTS = { spaces: [P1, P2], scope: "PARTS" as const };
  const rules = (relayBasis: string | null, value = "No smoking") => sourced("VALUE", value, "OWNER_STATED", { ...heardByB, relayBasis });
  const bed = (relayBasis: string | null) => ({ code: "BED", presence: "YES", source: "OWNER_STATED", ...heardByB, relayBasis });
  const reported = (relayBasis: string | null) => ({
    hazardId: "H1",
    spaceId: null,
    previous: null,
    description: "Loose rail",
    severity: "MINOR",
    status: "OWNER_REPORTED_FIXED",
    statusNote: "Fixed",
    ownerReportedOn: "2026-10-20",
    receivedByUserId: B,
    relayBasis,
  });
  /** The newer content: someone else saved the three statements with another word on how they reached them. */
  const newer = emptyContent("PARTS");
  Object.assign(newer.terms.common ?? {}, { houseRules: { ...rules("Told in the office"), meta: siteMeta() } });
  newer.amenities.sharedItems = [{ ...bed("Told in the office"), meta: siteMeta() }] as never;
  newer.safety.hazards = { state: "VALUE", naReason: null, value: [{ ...reported("Told in the office"), meta: siteMeta() }] } as never;

  it.each([
    ["field", "terms", HOUSE_RULES, rules],
    ["item", "amenities", BED, bed],
    ["fix report", "safety", HAZARD, reported],
  ] as const)("rebase_%s_onlyTheRelayTextDiffers_isNamedAsNotKept", (_name, group, key, unit) => {
    const draft = (relayBasis: string | null) => ({ version: 1, created: [], edits: { [key]: unit(relayBasis) } });
    expect(rebaseDraft(draft("Her message"), group, newer[group] as never, PARTS)).toEqual({ edits: {}, dropped: [key], relayOnly: [key] });
    // Nothing was typed: there is nothing to name.
    expect(rebaseDraft(draft(null), group, newer[group] as never, PARTS)).toEqual({ edits: {}, dropped: [] });
  });

  it("dropped_relayTextOnly_carriesTheText", () => {
    const area = unitKey.spaceField("dimensions", P2, "area");
    const edits = { [HAZARD]: reported("Her message"), [area]: sourced("VALUE", 9, "MEASURED") };
    expect(droppedEdits({ dropped: [HAZARD, area], relayOnly: [HAZARD] }, edits)).toEqual([
      { key: HAZARD, spaceId: null, relay: "Her message" },
      { key: area, spaceId: P2 },
    ]);
  });

  const REPORT_TOUCHED = { [HAZARD]: ["report"] };

  /** The user's own G1 save (screen version 2, answer 3) over a draft of G5; `named` and `left` are what it makes of it. */
  function cascade(version: number, edit: Record<string, unknown>, { before = viewOf(newer, 2), viewer = A } = {}) {
    const { drafts } = createTabMemory();
    const keyOf = (group: ChecklistGroupPath) => checklistDraftKey({ userId: "u1", leadId: "L1", checklistId: "C1", group });
    drafts.set(keyOf("safety"), writeChecklistDraft(version, { [HAZARD]: edit }, []));
    const named = rebaseOtherDrafts(drafts, keyOf, [before], viewOf(newer, 3), viewer);
    return { named, left: readChecklistDraft(drafts.get(keyOf("safety")) ?? "") };
  }

  it("cascade_relayTextTypedOnAfterTheOwnSave_stays", () => {
    const edit = reported("Told in the office by phone");
    expect(cascade(2, edit)).toEqual({ named: {}, left: { version: 3, edits: { [HAZARD]: edit }, created: [], touched: REPORT_TOUCHED } });
  });

  it("cascade_relayTextInAnOpenConflict_waitsForTheChoice", () => {
    const edit = reported("Her message");
    expect(cascade(1, edit)).toEqual({ named: {}, left: { version: 1, edits: { [HAZARD]: edit }, created: [], touched: REPORT_TOUCHED } });
  });

  it("cascade_relayTextOverAnotherPersonsReport_isNamed_butNotInAnOpenConflict", () => {
    const edit = reported("Her message");
    expect(cascade(2, edit, { viewer: C })).toEqual({ named: { safety: [{ key: HAZARD, spaceId: null, relay: "Her message" }] }, left: null });
    expect(cascade(1, edit, { viewer: C })).toEqual({ named: {}, left: { version: 1, edits: { [HAZARD]: edit }, created: [], touched: REPORT_TOUCHED } });
  });

  it("cascade_relayTextOfARiskInTheRemovedSpace_followsTheRisk", () => {
    const GONE = "01JE2EGONE0000000000000001";
    const inTheSpace = emptyContent("PARTS");
    inTheSpace.identification.spaces?.push({ spaceId: GONE, code: "P3", location: "Floor 1", description: null } as never);
    inTheSpace.safety.hazards = { state: "VALUE", naReason: null, value: [{ ...reported("Told in the office"), spaceId: GONE, meta: siteMeta() }] } as never;
    const edit = { ...reported("Told in the office by phone"), spaceId: GONE };
    const detached = { [HAZARD]: { ...edit, spaceId: null } };
    expect(cascade(2, edit, { before: viewOf(inTheSpace, 2) })).toEqual({ named: {}, left: { version: 3, edits: detached, created: [], touched: REPORT_TOUCHED } });
    // In an open conflict too: the person has not chosen yet.
    expect(cascade(1, edit, { before: viewOf(inTheSpace, 2) })).toEqual({ named: {}, left: { version: 1, edits: detached, created: [], touched: REPORT_TOUCHED } });
  });

  it("cascade_moveToTheRemovedSpaceUndone_namesItsRelayText", () => {
    // The move to another space was the whole change: without it the statement is the stored one and its box is closed.
    const moved = { ...reported("Her message"), spaceId: "01JE2EGONE0000000000000001" };
    expect(cascade(2, moved, { viewer: C })).toEqual({ named: { safety: [{ key: HAZARD, spaceId: moved.spaceId, relay: "Her message" }] }, left: null });
  });

  it("notKept_nextOnes_joinTheTextsNotDismissed", () => {
    const area = { key: unitKey.spaceField("dimensions", P2, "area"), spaceId: P2 };
    const text = { key: HAZARD, spaceId: null, relay: "Her message" };
    const other = { ...text, relay: "Her second message" };
    expect(withNotKept(undefined, [area])).toEqual([area]);
    expect(withNotKept([area, text], [area, other])).toEqual([text, area, other]);
    expect(withNotKept([text], [text])).toEqual([text]);
  });

  it("rebase_anotherStatement_keepsItsRelayText", () => {
    const edits = { [HOUSE_RULES]: rules("Her message", "No pets") };
    expect(rebaseDraft({ version: 1, created: [], edits }, "terms", newer.terms, PARTS)).toEqual({ edits, dropped: [] });
  });

  it.each([
    ["field", "terms", HOUSE_RULES, rules],
    ["item", "amenities", BED, bed],
    ["fix report", "safety", HAZARD, reported],
  ] as const)("rebase_own_%s_theTextStaysAnEdit", (_name, group, key, unit) => {
    // The content names A as the one who entered it.
    const rebased = (relayBasis: string | null) =>
      rebaseDraft({ version: 1, created: [], edits: { [key]: unit(relayBasis) } }, group, newer[group] as never, PARTS, A);
    expect(rebased("Her message")).toEqual({ edits: { [key]: unit("Her message") }, dropped: [] });
    expect(rebased("")).toEqual({ edits: { [key]: unit("") }, dropped: [] });
    // Emptied by the page, not by the person: the stored text is back.
    expect(rebased(null)).toEqual({ edits: {}, dropped: [] });
  });

  it("rebase_anotherPersonsReport_theOtherEditOfTheRiskStays_withTheStoredText", () => {
    const longer = (relayBasis: string | null) => ({ ...reported(relayBasis), description: "Loose rail on the stairs" });
    const rebased = (relayBasis: string | null) =>
      rebaseDraft({ version: 1, created: [], edits: { [HAZARD]: longer(relayBasis) } }, "safety", newer.safety, PARTS, C);
    expect(rebased("Her message")).toEqual({ edits: { [HAZARD]: longer("Told in the office") }, dropped: [HAZARD], relayOnly: [HAZARD] });
    expect(rebased("Told in the office")).toEqual({ edits: { [HAZARD]: longer("Told in the office") }, dropped: [] });
  });

  it("answer_moveUndoneByTheAnswer_leavesNoHiddenEdit", () => {
    // Nothing of the edit is left on screen: the risk stands where it stood, and its text is another person's.
    const moved = { ...reported("Her message"), spaceId: "01JE2EGONE0000000000000001" };
    const after = draftAfterAnswer({ version: 1, edits: { [HAZARD]: moved }, created: [] }, { edits: {}, created: [] }, "safety", viewOf(newer, 2), C);
    expect(after).toEqual({ draft: null, dropped: [{ key: HAZARD, spaceId: moved.spaceId, relay: "Her message" }] });
  });

  it("saveRefused_statementPutBackMeanwhile_isNoEdit", () => {
    const units = new Map<string, unknown>([[HOUSE_RULES, rules("Told in the office")]]);
    const left = (relayBasis: string | null, value?: string) => dropSettledEdits({ edits: { [HOUSE_RULES]: rules(relayBasis, value) }, created: [] }, units).edits;
    expect(left(null)).toEqual({});
    expect(left("Told in the office, then by phone")).toEqual({ [HOUSE_RULES]: rules("Told in the office, then by phone") });
    expect(left("")).toEqual({ [HOUSE_RULES]: rules("") });
    expect(left(null, "No pets")).toEqual({ [HOUSE_RULES]: rules(null, "No pets") });
  });

  it("saveRefused_theStatementStoredMeanwhileWithoutAText_aTypedTextStaysForTheCompareView", () => {
    // Someone else, who heard it themselves, stored the same statement: the text is named when the person chooses.
    const units = new Map<string, unknown>([[HOUSE_RULES, rules(null)]]);
    const typed = { [HOUSE_RULES]: rules("Her message") };
    expect(dropSettledEdits({ edits: typed, created: [] }, units).edits).toEqual(typed);
  });

  it("saveRefused_reportPutBackMeanwhile_theOtherEditOfTheRiskHasTheStoredText", () => {
    const units = new Map<string, unknown>([[HAZARD, reported("Told in the office")]]);
    const longer = { description: "Loose rail on the stairs" };
    const { edits } = dropSettledEdits({ edits: { [HAZARD]: { ...reported(null), ...longer } }, created: [] }, units);
    expect(edits).toEqual({ [HAZARD]: { ...reported("Told in the office"), ...longer } });
  });

  it("answer_relayTextTypedOn_stays", () => {
    // AS-D4: what was typed since the save stays, also when only this text went on.
    const sent: SentEdits = { edits: { [HOUSE_RULES]: rules("Told in") }, created: [] };
    const content = emptyContent("PARTS");
    Object.assign(content.terms.common ?? {}, { houseRules: { ...rules("Told in"), meta: siteMeta() } });
    const typedOn = { [HOUSE_RULES]: rules("Told in the office") };
    const after = draftAfterAnswer({ version: 1, edits: typedOn, created: [] }, sent, "terms", viewOf(content, 2), A);
    expect(after).toEqual({ draft: { version: 2, edits: typedOn, created: [] }, dropped: [] });
  });
});

describe("a stored risk of which the user touched some parts only (SV-465)", () => {
  const KEY = unitKey.hazard("H1");
  const PARTS = { spaces: [P1, P2], scope: "PARTS" as const };
  const RISK = { hazardId: "H1", spaceId: null, previous: null, description: "Loose rail", severity: "MINOR", status: "OPEN", statusNote: null, ownerReportedOn: null, receivedByUserId: null, relayBasis: null };
  const REPORT = { status: "OWNER_REPORTED_FIXED", statusNote: "Fixed", ownerReportedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Told in the office" };
  const LATER = { ...REPORT, ownerReportedOn: "2026-10-22", receivedByUserId: C, relayBasis: "Her message" };
  const MINE = { ...RISK, ...REPORT, description: "Loose rail upstairs" };
  const contentWith = (risk: Record<string, unknown>) => {
    const content = emptyContent("PARTS");
    content.safety.hazards = { state: "VALUE", naReason: null, value: [{ ...RISK, ...risk, meta: siteMeta() }] } as never;
    return content;
  };
  const draft = (touched?: string[], edit: Record<string, unknown> | null = MINE): ChecklistDraft =>
    ({ version: 1, edits: { [KEY]: edit }, created: [], ...(touched && { touched: { [KEY]: touched } }) }) as ChecklistDraft;

  it("text_holdsTheTouchedPartsOfItsEditsOnly", () => {
    const touched = { [KEY]: ["description"], "safety/hazards/H2": ["report"] } as never;
    expect(readChecklistDraft(writeChecklistDraft(1, { [KEY]: MINE }, [], touched))).toEqual(draft(["description"]));
    expect(JSON.parse(writeChecklistDraft(1, { [KEY]: MINE }, []))).toEqual({ version: 1, edits: { [KEY]: MINE }, created: [] });
  });

  it("saveMine_onlyTheDescriptionTouched_theNewerReportStays", () => {
    const { edits, dropped } = rebaseDraft(draft(["description"]), "safety", contentWith(LATER).safety, PARTS, A);
    expect(edits).toEqual({ [KEY]: { ...RISK, ...LATER, description: "Loose rail upstairs" } });
    expect(dropped).toEqual([]);
  });

  it("saveMine_onlyTheDescriptionTouched_anotherTextOfTheReport_isNotNamed", () => {
    const { edits, ...notKept } = rebaseDraft(draft(["description"]), "safety", contentWith({ ...REPORT, relayBasis: "By phone" }).safety, PARTS, C);
    expect(edits).toEqual({ [KEY]: { ...MINE, relayBasis: "By phone" } });
    expect(notKept).toEqual({ dropped: [] });
  });

  it("saveMine_partsNotKnown_theWholeEditStays", () => {
    expect(rebaseDraft(draft(), "safety", contentWith(LATER).safety, PARTS, A).edits).toEqual({ [KEY]: MINE });
  });

  it("answer_partTypedOn_theRestIsAsStored", () => {
    const sent: SentEdits = { edits: { [KEY]: { ...MINE, description: "Loose" } }, created: [] };
    const after = draftAfterAnswer(draft(["description"]), sent, "safety", viewOf(contentWith({ ...REPORT, description: "Loose" }), 2), A);
    expect(after).toEqual({ draft: { ...draft(["description"]), version: 2 }, dropped: [] });
  });

  it("answer_partPutBackMeanwhile_staysTouched", () => {
    const sent: SentEdits = { edits: { [KEY]: MINE }, created: [] };
    const back = { ...RISK, ...REPORT };
    const after = draftAfterAnswer(draft(["description"], back), sent, "safety", viewOf(contentWith({ ...REPORT, description: MINE.description }), 2), A);
    expect(after.draft).toEqual({ ...draft(["description"], back), version: 2 });
  });

  it("answer_overtakenByARead_aPartTheUserNeverTouched_isNotTheirs", () => {
    // Someone else's newer report was read before the answer: the edit typed on it carries that report, untouched.
    const sent: SentEdits = { edits: { [KEY]: { ...RISK, description: "Loose" } }, created: [] };
    const typedOn = { ...RISK, ...LATER, description: "Loose rail upstairs" };
    const after = draftAfterAnswer(draft(["description"], typedOn), sent, "safety", viewOf(contentWith({ description: "Loose" }), 2), A);
    expect(after.draft).toEqual({ version: 2, edits: { [KEY]: { ...RISK, description: "Loose rail upstairs" } }, created: [], touched: { [KEY]: ["description"] } });
  });

  it("answer_nothingTouchedSince_leavesNoDraft", () => {
    const sent: SentEdits = { edits: { [KEY]: MINE }, created: [] };
    const readOn = { ...MINE, ...LATER };
    expect(draftAfterAnswer(draft([], readOn), sent, "safety", viewOf(contentWith(MINE), 2), A)).toEqual({ draft: null, dropped: [] });
  });

  it.each([
    ["alone", ["severity"], { ...RISK, description: "Loose" }],
    ["withTheTextTypedOn", ["description", "severity"], { ...RISK, description: "Loose rail upstairs" }],
  ])("answer_aPartSetBackOnANewerScreen_%s_staysTheUsers", (_name, touched, typed) => {
    // The save stored "Loose". Someone else then made the risk important, a read showed that, and the user chose the
    // severity again that the save had carried.
    const sent: SentEdits = { edits: { [KEY]: { ...RISK, description: "Loose" } }, created: [] };
    const typedOn = { ...draft(touched, typed), newer: [KEY] };
    const after = draftAfterAnswer(typedOn, sent, "safety", viewOf(contentWith({ description: "Loose" }), 2), A);
    expect(after).toEqual({ draft: { ...draft(touched, typed), version: 2 }, dropped: [] });
    const onScreen = rebaseDraft(after.draft as ChecklistDraft, "safety", contentWith({ description: "Loose", severity: "IMPORTANT" }).safety, PARTS, A);
    expect(onScreen.edits).toEqual({ [KEY]: typed });
  });

  it("text_holdsWhatWasTypedOnANewerScreen_whileItIsAnEdit", () => {
    const text = writeChecklistDraft(1, { [KEY]: MINE }, [], {}, [KEY, "safety/egress"]);
    expect(readChecklistDraft(text)).toEqual({ ...draft(), newer: [KEY] });
  });

  it("refused_partsNotTouched_takeTheStoredValues", () => {
    const units = unitsOfInput("safety", inputOfContent("safety", contentWith(LATER).safety, PARTS));
    expect(dropSettledEdits(draft(["description"]), units).edits).toEqual({ [KEY]: { ...MINE, ...LATER } });
    expect(dropSettledEdits(draft(["severity"], { ...RISK, ...REPORT }), units).edits).toEqual({});
  });

  it.each([
    ["withoutAConflict", 2, 3],
    ["inAnOpenConflict", 1, 1],
  ])("cascade_%s_whatG1DoesToTheSpace_touchesNothing", (_name, version, after) => {
    const { drafts } = createTabMemory();
    const keyOf = (group: ChecklistGroupPath) => checklistDraftKey({ userId: "u1", leadId: "L1", checklistId: "C1", group });
    const GONE = "01JE2EGONE0000000000000001";
    drafts.set(keyOf("safety"), writeChecklistDraft(version, { [KEY]: { ...MINE, spaceId: GONE } }, [], { [KEY]: ["description"] }));
    rebaseOtherDrafts(drafts, keyOf, [viewOf(contentWith({ ...REPORT, spaceId: GONE }), 2)], viewOf(contentWith(REPORT), 3), A);
    const left = readChecklistDraft(drafts.get(keyOf("safety")) ?? "");
    expect(left).toEqual({ version: after, edits: { [KEY]: MINE }, created: [], touched: { [KEY]: ["description"] } });
    // Someone else moves the risk to P2 then: it stands there.
    const next = rebaseDraft(left as ChecklistDraft, "safety", contentWith({ ...LATER, spaceId: P2 }).safety, PARTS, A);
    expect(next.edits).toEqual({ [KEY]: { ...MINE, ...LATER, spaceId: P2 } });
  });
});

describe("the list of risks over newer content (survey-checklist AS-D12, SV-465)", () => {
  const LIST = unitKey.hazardList;
  const NONE = { state: "VALUE", naReason: null };
  const NOT_CHECKED = { state: "UNKNOWN", naReason: null };
  const over = (hazards: Record<string, unknown>, edits: Record<string, unknown>, created: string[] = []) => {
    const content = emptyContent("PARTS");
    content.safety.hazards = hazards as never;
    const rebased = rebaseDraft({ version: 1, edits, created }, "safety", content.safety, CTX, A);
    return [Object.keys(rebased.edits), rebased.dropped];
  };
  const SEEN = { ...NONE, value: [{ ...risk("Loose rail"), meta: siteMeta() }] };

  it("noneSeen_overARiskAddedMeanwhile_isNamed_andTheRiskStays", () => {
    expect(over(SEEN, { [LIST]: NONE })).toEqual([[], [LIST]]);
  });

  it("noneSeen_withEveryStoredRiskRemoved_stays", () => {
    expect(over(SEEN, { [RISK]: null, [LIST]: NONE })).toEqual([[RISK, LIST], []]);
    expect(over({ ...NOT_CHECKED, value: null }, { [LIST]: NONE })).toEqual([[LIST], []]);
  });

  it.each([
    ["noneSeen", NONE, []],
    ["notChecked", NOT_CHECKED, null],
  ])("sameChoiceStoredMeanwhile_%s_isNoEdit", (_name, choice, value) => {
    expect(over({ ...choice, value }, { [LIST]: choice })).toEqual([[], []]);
  });

  it.each([
    ["noneSeen", false, NONE],
    ["noneSeen", true, NONE],
    ["notChecked", false, NOT_CHECKED],
  ])("%s_takenBackByARisk_goesWithTheRisksSpace (open conflict: %s)", (_name, waits, choice) => {
    // The risk stood in P2, which G1 no longer has: the choice before it must not turn up again and be saved.
    const added = unitKey.hazard("H2");
    const edits = { [LIST]: choice, [added]: { ...risk("No light"), hazardId: "H2", spaceId: P2 } };
    const { safety } = emptyContent("PARTS");
    const rebased = rebaseDraft({ version: 1, edits, created: [added] }, "safety", safety, { ...CTX, spaces: [P1] }, A, waits);
    expect(rebased).toEqual({ edits: {}, dropped: [added] });
  });

  it.each(["byHand", "withTheSpace"])("takenBackChoice_%s_leavesTheSameDraft", (how) => {
    const added = unitKey.hazard("H2");
    const content = emptyContent("PARTS");
    content.safety.hazards = SEEN as never;
    const at = { storedUnits: unitsOfInput("safety", inputOfContent("safety", content.safety, CTX)), sent: null };
    const none = applyUnitChanges({ edits: {}, created: [] }, [[RISK, null], [LIST, NONE]], at);
    const draft = applyUnitChanges(none, [[added, { ...risk("No light"), hazardId: "H2", spaceId: P2 }, true]], at);
    const left =
      how === "byHand"
        ? applyUnitChanges(draft, [[added, null]], at)
        : rebaseDraft({ version: 1, ...draft }, "safety", content.safety, { ...CTX, spaces: [P1] }, A);
    expect(left.edits).toEqual({ [RISK]: null });
  });

  it("noneSeen_thenARiskAdded_namesNothing", () => {
    const added = unitKey.hazard("H2");
    expect(over(SEEN, { [LIST]: NONE, [added]: { ...risk("No light"), hazardId: "H2" } }, [added])).toEqual([[added], []]);
  });
});

describe("checklist drafts in the tab memory", () => {
  it("keys them by user, lead, checklist and group in the shared store, and sign-out drops them", () => {
    const memory = createTabMemory();
    const key = checklistDraftKey({ userId: "u1", leadId: "L1", checklistId: "C1", group: "terms" });
    memory.guard.observe({ status: "signed-in", user: { userId: "u1" } });
    memory.drafts.set(key, "x");
    expect(memory.drafts.get(key)).toBe("x");
    memory.guard.observe({ status: "signed-out", user: null });
    expect(memory.drafts.get(key)).toBeUndefined();
  });

  it("drops every group draft of one checklist (404), and only those", () => {
    const memory = createTabMemory();
    const keys = CHECKLIST_DRAFT_GROUPS.flatMap((group) => {
      const key = { userId: "u1", leadId: "L1", checklistId: "C1", group };
      return [checklistDraftKey(key), checklistCorrectionKey(key)];
    });
    const other = checklistDraftKey({ userId: "u1", leadId: "L1", checklistId: "C2", group: "terms" });
    for (const key of [...keys, other]) memory.drafts.set(key, "x");
    dropChecklistDrafts(memory.drafts, { userId: "u1", leadId: "L1", checklistId: "C1" });
    expect(keys.map((key) => memory.drafts.get(key))).toEqual(keys.map(() => undefined));
    expect(memory.drafts.get(other)).toBe("x");
  });
});

describe("the edits a typed correction explains (SV-403)", () => {
  const seen = (unitKey: string) => ({ kind: "entered-by" as const, unitKey, name: "Lan" });

  it("correctedEdits_everyReasonNamesAnEdit_areThoseEdits", () => {
    expect(correctedEdits([seen("a"), seen("a")], { a: 1, b: 2 })).toBe(JSON.stringify(["a"]));
  });

  it.each([
    ["the server asked, with no reason", []],
    ["the reasons are about other groups", [seen("elsewhere")]],
    ["one reason names no edit (a charge override names the common charge)", [seen("a"), seen("elsewhere")]],
  ])("correctedEdits_%s_areAllEdits", (_name, reasons) => {
    expect(correctedEdits(reasons, { a: 1, b: 2 })).toBe(JSON.stringify(["a", "b"]));
  });

  it("correctionOutlived_whenNoneOfItsEditsIsLeft", () => {
    const keys = JSON.stringify(["a", "b"]);
    expect(correctionOutlived(keys, { b: 2, c: 3 })).toBe(false);
    expect(correctionOutlived(keys, { c: 3 })).toBe(true);
    expect(correctionOutlived("", { c: 3 })).toBe(true);
  });
});

const NOTE = unitKey.spaceField("dimensions", P1, "layoutNote");
const NOTE_2 = unitKey.spaceField("dimensions", P2, "layoutNote");
const RISK = unitKey.hazard("H1");
const CTX = { spaces: [P1, P2], scope: "PARTS" as const };
const risk = (description: string) => ({ hazardId: "H1", spaceId: null, previous: null, description, severity: "MINOR", status: "OPEN", statusNote: null, ownerReportedOn: null, receivedByUserId: null, relayBasis: null });
const none: SentEdits = { edits: {}, created: [] };

/** The checklist with the note of P1 and one risk, or without them, every group at `version`. */
function stored(version: number, note: string | null, description: string | null = null) {
  const content = emptyContent("PARTS");
  content.dimensions.spaces![0].layoutNote = note;
  if (description !== null) content.safety.hazards = { state: "VALUE", naReason: null, value: [{ ...risk(description), meta: siteMeta() }] } as never;
  return viewOf(content, version);
}
const unitsOf = (view: ReturnType<typeof stored>, group: "dimensions" | "safety") =>
  unitsOfInput(group, inputOfContent(group, view.groups?.[group]?.content as never, CTX));

describe("the save that has no answer yet (survey-checklist AS-D7, AS-D7b)", () => {
  const SAVE: UnansweredSave = {
    id: "S1",
    group: "dimensions",
    body: { expectedVersion: 3, correction: null, content: { spaces: [] } },
    cascade: false,
    pressed: true,
    sent: { edits: { [NOTE]: "Two rooms" }, created: [] },
    versions: { identification: 2, dimensions: 3 },
    notBefore: 1234.5,
  };

  it("unanswered_writtenAndRead_isTheSame", () => {
    expect(readUnanswered(writeUnanswered(SAVE))).toEqual(SAVE);
    expect(writeUnanswered(null)).toBe("");
  });

  it.each([
    ["no text", ""],
    ["no JSON", "{nope"],
    ["null", "null"],
    ["no id", JSON.stringify({ ...SAVE, id: 1 })],
    ["an unknown group", JSON.stringify({ ...SAVE, group: "evidence" })],
    ["no body", JSON.stringify({ ...SAVE, body: null })],
    ["no edits", JSON.stringify({ ...SAVE, sent: { created: [] } })],
    ["no versions", JSON.stringify({ ...SAVE, versions: null })],
    ["no time", JSON.stringify({ ...SAVE, notBefore: "soon" })],
  ])("unanswered_unreadableText_isNone: %s", (_name, text) => {
    expect(readUnanswered(text)).toBeNull();
  });

  it("dropChecklistDrafts_takesTheUnansweredSaveToo", () => {
    const { drafts } = createTabMemory();
    const key = { userId: "u1", leadId: "L1", checklistId: "C1" };
    const other = checklistUnansweredKey({ ...key, checklistId: "C2" });
    drafts.set(checklistUnansweredKey(key), writeUnanswered(SAVE));
    drafts.set(other, writeUnanswered(SAVE));
    dropChecklistDrafts(drafts, key);
    expect(drafts.get(checklistUnansweredKey(key))).toBeUndefined();
    expect(readUnanswered(drafts.get(other) ?? "")).toEqual(SAVE);
  });
});

describe("an edit typed around a save (survey-checklist AS-D4)", () => {
  const typed = (value: unknown, draft: SentEdits, at: { stored: string | null; sent: SentEdits | null }) =>
    applyUnitChanges(draft, [[NOTE, value]], { storedUnits: unitsOf(stored(1, at.stored), "dimensions"), sent: at.sent });
  const sentB: SentEdits = { edits: { [NOTE]: "B" }, created: [] };

  it("unitChange_noSaveOut_droppedWhenStored", () => {
    expect(typed("A ", { edits: { [NOTE]: "AB" }, created: [] }, { stored: "A", sent: null })).toEqual(none);
    expect(typed("AB", none, { stored: "A", sent: null })).toEqual({ edits: { [NOTE]: "AB" }, created: [] });
  });

  it("unitChange_valuePutBack_staysAnEdit", () => {
    expect(typed("A", sentB, { stored: "A", sent: sentB })).toEqual({ edits: { [NOTE]: "A" }, created: [] });
  });

  it("unitChange_readsLikeTheSentAgain_staysAnEdit", () => {
    expect(typed("B", { edits: { [NOTE]: "Bx" }, created: [] }, { stored: "A", sent: sentB })).toEqual(sentB);
  });

  it("unitChange_equalToStoredAndSent_isDropped", () => {
    // A read showed the sent text before the answer came.
    expect(typed("B", { edits: { [NOTE]: "Bx" }, created: [] }, { stored: "B", sent: sentB })).toEqual(none);
    // A unit that was not sent has only its stored value to be compared with.
    const other: SentEdits = { edits: { [NOTE_2]: "C" }, created: [] };
    expect(typed("A", { edits: { [NOTE]: "AB" }, created: [] }, { stored: "A", sent: other })).toEqual(none);
  });

  it("unitChange_newEntryRemovedAfterSending_staysARemoval", () => {
    const draft: SentEdits = { edits: { [RISK]: risk("Loose rail") }, created: [RISK] };
    const at = { storedUnits: unitsOf(stored(1, null), "safety"), sent: draft };
    expect(applyUnitChanges(draft, [[RISK, null]], at)).toEqual({ edits: { [RISK]: null }, created: [RISK] });
  });

  it("unitChange_newEntryRemovedNotSent_isDropped", () => {
    const draft: SentEdits = { edits: { [RISK]: risk("Loose rail") }, created: [RISK] };
    for (const sent of [null, none]) {
      expect(applyUnitChanges(draft, [[RISK, null]], { storedUnits: unitsOf(stored(1, null), "safety"), sent })).toEqual(none);
    }
  });

  it("settledEdits_afterARefusedSave_areDropped", () => {
    const units = new Map([...unitsOf(stored(1, "A"), "dimensions"), ...unitsOf(stored(1, "A"), "safety")]);
    const draft: SentEdits = { edits: { [NOTE]: "A", [NOTE_2]: "C", [RISK]: null }, created: [RISK] };
    expect(dropSettledEdits(draft, units)).toEqual({ edits: { [NOTE_2]: "C" }, created: [] });
  });
});

describe("the edits after the answer to a save (survey-checklist AS-D4)", () => {
  const draftOf = (edits: Record<string, unknown>, created: string[] = [], version = 1): ChecklistDraft => ({ version, edits, created });
  const sentB: SentEdits = { edits: { [NOTE]: "B" }, created: [] };

  it("answer_textTypedOn_staysOnTheNewVersion", () => {
    const after = draftAfterAnswer(draftOf({ [NOTE]: "B and more" }), sentB, "dimensions", stored(2, "B"));
    expect(after).toEqual({ draft: draftOf({ [NOTE]: "B and more" }, [], 2), dropped: [] });
  });

  it("answer_valuePutBack_staysAnEdit", () => {
    const after = draftAfterAnswer(draftOf({ [NOTE]: "A" }), sentB, "dimensions", stored(2, "B"));
    expect(after.draft).toEqual(draftOf({ [NOTE]: "A" }, [], 2));
  });

  it("answer_aStatementPutBackOnANewerScreen_stays", () => {
    // The save stored this statement, someone else changed it, and the user entered it again before the answer.
    const key = unitKey.commonTerm("houseRules");
    const rules = sourced("VALUE", "No smoking", "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Her message" });
    const content = emptyContent("PARTS");
    Object.assign(content.terms.common ?? {}, { houseRules: { ...rules, meta: ownerMeta(B, "2026-10-20", A) } });
    const sent: SentEdits = { edits: { [key]: rules }, created: [] };
    const after = draftAfterAnswer({ ...draftOf({ [key]: rules }), newer: [key] }, sent, "terms", viewOf(content, 2), A);
    expect(after).toEqual({ draft: draftOf({ [key]: rules }, [], 2), dropped: [] });
  });

  it("answer_entryRemoved_staysRemoved", () => {
    const sent: SentEdits = { edits: { [RISK]: risk("Loose rail") }, created: [RISK] };
    const after = draftAfterAnswer(draftOf({ [RISK]: null }, [RISK]), sent, "safety", stored(2, null, "Loose rail"));
    expect(after.draft).toEqual(draftOf({ [RISK]: null }, [], 2));
  });

  it("answer_nothingTypedSince_leavesNoDraft", () => {
    // The space at the end is the one the server trims.
    const after = draftAfterAnswer(draftOf({ [NOTE]: "B " }), sentB, "dimensions", stored(2, "B"));
    expect(after).toEqual({ draft: null, dropped: [] });
    expect(draftAfterAnswer(null, sentB, "dimensions", stored(2, "B"))).toEqual({ draft: null, dropped: [] });
  });

  it("answer_readShowedTheSentFirst_valuePutBack_staysAnEdit", () => {
    // "A" typed after a read had shown "B": an edit against the stored, kept, and no conflict on the answer.
    const typedBack = applyUnitChanges(sentB, [[NOTE, "A"]], { storedUnits: unitsOf(stored(2, "B"), "dimensions"), sent: sentB });
    const after = draftAfterAnswer({ version: 1, ...typedBack }, sentB, "dimensions", stored(2, "B"));
    expect(after.draft).toEqual(draftOf({ [NOTE]: "A" }, [], 2));
  });

  it("answer_heldEdits_stay", () => {
    const after = draftAfterAnswer(draftOf({ [NOTE]: "B", [NOTE_2]: "waits" }), sentB, "dimensions", stored(2, "B"));
    expect(after.draft).toEqual(draftOf({ [NOTE_2]: "waits" }, [], 2));
  });

  it("answer_anEditOfASpaceThatIsGone_isNamed", () => {
    const answer = stored(2, "B");
    const g1 = answer.groups?.identification?.content;
    if (g1?.spaces) g1.spaces = g1.spaces.filter((space) => space.spaceId === P1);
    const after = draftAfterAnswer(draftOf({ [NOTE_2]: "typed on" }), sentB, "dimensions", answer);
    expect(after).toEqual({ draft: null, dropped: [{ key: NOTE_2, spaceId: P2 }] });
  });

  it("answer_aNewEntryThatIsStoredNow_isNoLongerNew", () => {
    // Removed by someone else later, it is a removed entry, not one the person is adding.
    const sent: SentEdits = { edits: { [RISK]: risk("Loose rail") }, created: [RISK] };
    const after = draftAfterAnswer(draftOf({ [RISK]: risk("Loose rail on the left") }, [RISK]), sent, "safety", stored(2, null, "Loose rail"));
    expect(after.draft).toEqual({ ...draftOf({ [RISK]: risk("Loose rail on the left") }, [], 2), touched: { [RISK]: ["description"] } });
  });
});
