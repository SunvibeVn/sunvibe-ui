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
  dropSettledEdits,
  rebaseDraft,
  readChecklistDraft,
  readUnanswered,
  type SentEdits,
  type UnansweredSave,
  writeChecklistDraft,
  writeUnanswered,
} from "./checklist-draft";
import { emptyContent, P1, P2, plain, siteMeta, sourced, viewOf } from "./fixtures.test-support";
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
    expect(after.draft).toEqual(draftOf({ [RISK]: risk("Loose rail on the left") }, [], 2));
  });
});
