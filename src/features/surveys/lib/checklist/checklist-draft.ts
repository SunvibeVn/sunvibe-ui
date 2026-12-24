import type { DraftKey, DraftStore } from "@/features/lead-shared/client";

import {
  CHECKLIST_GROUP_PATHS,
  type ChecklistContent,
  type ChecklistGroupPath,
  type ChecklistSaveBody,
  type ChecklistView,
} from "../../types";
import { contextOf, type CorrectionReason, metaOfUnits } from "./correction-rule";
import { inputOfContent, type GroupContext, type GroupEdits, type UnitValue, unitsOfInput } from "./group-input";
import { enteredBy, relayOf, sameStatement, withRelayRule } from "./receiver-options";
import { editsOver, hasOwnRisk, type TouchedParts, touchedRisks } from "./risk-edit-state";
import { sameUnit } from "./unit-equality";
import { parseUnitKey, spaceIdOfKey, spaceOfUnit, unitKey } from "./units";

// Checklist drafts (survey-checklist spec 6.2 Drafts): per group, only the units the user changed, with the group
// version they were typed on, in the tab-memory store beside the other workspace drafts (never browser storage), so
// they are dropped on sign-out with them. A resubmit never puts back what someone else changed: of a stored risk the
// draft names the parts that the user touched, and the others follow the stored risk (SV-465).

export type ChecklistDraftKey = { userId: string; leadId: string; checklistId: string; group: ChecklistGroupPath };

/** The groups a checklist keeps drafts for (G7 has no content). */
export const CHECKLIST_DRAFT_GROUPS = CHECKLIST_GROUP_PATHS;

/** The key of a checklist group's draft in the shared draft store. */
export function checklistDraftKey({ userId, leadId, checklistId, group }: ChecklistDraftKey): DraftKey {
  return { userId, leadId, form: `checklist:${checklistId}:${group}` };
}

/** What is typed in a correction box: why, and the date and text of its basis (survey-checklist BR-22). */
export type CorrectionText = { reason: string; basisDate: string; basisText: string };

export const NO_CORRECTION: CorrectionText = { reason: "", basisDate: "", basisText: "" };

/** A typed correction with the edits it was typed for, their unit keys as one JSON text. */
export type CorrectionDraft = CorrectionText & { editKeys: string };

export const NO_CORRECTION_DRAFT: CorrectionDraft = { ...NO_CORRECTION, editKeys: "" };

/**
 * The edits a correction explains: those its reasons name. Every edit when a reason names none (a charge override names
 * the common charge, a G1 change the units it clears in other groups) or the server asked: no text is dropped too early.
 */
export function correctedEdits(reasons: readonly CorrectionReason[], edits: GroupEdits): string {
  const named = [...new Set(reasons.map((reason) => reason.unitKey))];
  const known = named.length > 0 && named.every((key) => Object.hasOwn(edits, key));
  return JSON.stringify(known ? named : Object.keys(edits));
}

/** True when none of the edits a correction was typed for is left: it must not turn up as the reason of another one. */
export function correctionOutlived(editKeys: string, edits: GroupEdits): boolean {
  return editKeys === "" || !(JSON.parse(editKeys) as string[]).some((key) => Object.hasOwn(edits, key));
}

/** The key of the correction typed for a group's save: kept beside the edits it explains until they are saved (SV-403). */
export function checklistCorrectionKey({ userId, leadId, checklistId, group }: ChecklistDraftKey): DraftKey {
  return { userId, leadId, form: `checklist:${checklistId}:${group}:correction` };
}

/** The edits that a save carried, with the entries among them that the user had added. */
export type SentEdits = { edits: GroupEdits; created: string[] };

/** The group save that left and has no answer yet (survey-checklist AS-D7b): one per checklist, written when it is sent. */
export type UnansweredSave = {
  id: string;
  group: ChecklistGroupPath;
  body: ChecklistSaveBody[ChecklistGroupPath];
  /** A G1 save that also changes other groups. */
  cascade: boolean;
  /** Sent by the Save button, not by the page. */
  pressed: boolean;
  sent: SentEdits;
  /** The group versions on screen when it was sent. */
  versions: Partial<Record<ChecklistGroupPath, number>>;
  /** Not sent again before this time (`performance.now()`), which a 429 named; 0 without one. */
  notBefore: number;
};

/** The key of a checklist's unanswered save: in the tab's memory beside the drafts, dropped with them. */
export function checklistUnansweredKey({ userId, leadId, checklistId }: Omit<ChecklistDraftKey, "group">): DraftKey {
  return { userId, leadId, form: `checklist:${checklistId}:unanswered` };
}

export function writeUnanswered(save: UnansweredSave | null): string {
  return save === null ? "" : JSON.stringify(save);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The unanswered save of a text, or null for none or an unreadable one. */
export function readUnanswered(text: string): UnansweredSave | null {
  if (text === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(parsed) || !isObject(parsed.sent)) return null;
  const { id, group, body, sent, versions, notBefore } = parsed;
  if (typeof id !== "string" || typeof notBefore !== "number" || !isObject(body) || !isObject(versions)) return null;
  if (!isObject(sent.edits) || !Array.isArray(sent.created)) return null;
  if (!(CHECKLIST_GROUP_PATHS as readonly unknown[]).includes(group)) return null;
  return parsed as UnansweredSave;
}

/** Drops the drafts of every group of one checklist (it was submitted, or a photo or snapshot of it is gone, W16-32). */
export function dropChecklistDrafts(
  store: Pick<DraftStore, "clear">,
  key: Omit<ChecklistDraftKey, "group">,
): void {
  for (const group of CHECKLIST_DRAFT_GROUPS) {
    store.clear(checklistDraftKey({ ...key, group }));
    store.clear(checklistCorrectionKey({ ...key, group }));
  }
  store.clear(checklistUnansweredKey(key));
}

/**
 * A group's draft: the edits by unit key, the group version they were typed on, the entries the user created, and of
 * the stored risks among them the parts the user touched. `newer`: the edits typed on a newer screen than the one the
 * save without an answer was sent from; that answer says nothing about them.
 */
export type ChecklistDraft = { version: number; edits: GroupEdits; created: string[]; touched?: TouchedParts; newer?: string[] };

const withEdits = (created: readonly string[], edits: GroupEdits) => created.filter((key) => Object.hasOwn(edits, key));

/** The draft text; "" (no draft) when there is no edit. */
export function writeChecklistDraft(
  version: number,
  edits: GroupEdits,
  created: readonly string[],
  touched: TouchedParts = {},
  newer: readonly string[] = [],
): string {
  if (Object.keys(edits).length === 0) return "";
  const parts = Object.entries(touched).filter(([key]) => Object.hasOwn(edits, key));
  const typedOnNewer = withEdits(newer, edits);
  return JSON.stringify({
    version,
    edits,
    created: withEdits(created, edits),
    ...(parts.length > 0 && { touched: Object.fromEntries(parts) }),
    ...(typedOnNewer.length > 0 && { newer: typedOnNewer }),
  });
}

/** The draft of a text, or null for no draft or an unreadable one. */
export function readChecklistDraft(text: string): ChecklistDraft | null {
  if (text === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { version, edits, created, touched, newer } = parsed as Partial<ChecklistDraft>;
  if (typeof version !== "number" || typeof edits !== "object" || edits === null || Array.isArray(edits)) return null;
  const keysOf = (list: unknown) => (Array.isArray(list) ? list.filter((key): key is string => typeof key === "string") : []);
  return { version, edits, created: keysOf(created), ...(isObject(touched) && { touched }), ...(newer !== undefined && { newer: keysOf(newer) }) };
}

/**
 * The edits after the user changed units: a value equal to the stored one is no edit, nor is a new entry taken away
 * again. While a save of the group has no answer (`sent`), the server may hold the sent value already, so an edit goes
 * only when it equals both, and a new entry that was sent stays as a removal (survey-checklist AS-D4). A risk that is added
 * or edited takes back "None seen" or "Not checked" for good: it does not return when the risk goes (AS-7e).
 */
export function applyUnitChanges(
  draft: SentEdits,
  changes: readonly (readonly [key: string, value: UnitValue, created?: boolean])[],
  { storedUnits, sent }: { storedUnits: ReadonlyMap<string, UnitValue>; sent: SentEdits | null },
): SentEdits {
  const edits: GroupEdits = { ...draft.edits };
  let created = [...draft.created];
  for (const [key, value, isNew] of changes) {
    const stored = storedUnits.get(key);
    const wasSent = sent !== null && Object.hasOwn(sent.edits, key);
    if (storedUnits.has(key) && sameUnit(stored, value) && (!wasSent || sameUnit(sent.edits[key], value))) delete edits[key];
    else if (!storedUnits.has(key) && value === null && created.includes(key) && !wasSent) {
      delete edits[key];
      created = created.filter((entry) => entry !== key);
    } else edits[key] = value;
    if (value !== null && parseUnitKey(key)?.kind === "hazard") delete edits[unitKey.hazardList];
    if (isNew && !created.includes(key)) created.push(key);
  }
  return { edits, created };
}

/**
 * Drops the edits that equal the stored value: the save ended and its body was not stored (survey-checklist AS-D4). A
 * statement put back meanwhile has its stored text again, where nobody typed one (`settleRelay`).
 */
export function dropSettledEdits(draft: SentEdits & Pick<ChecklistDraft, "touched">, storedUnits: ReadonlyMap<string, UnitValue>): SentEdits {
  const settled = Object.entries(editsOver(draft.edits, draft.touched, storedUnits)).map(
    ([key, value]) => [key, relayOf(value) === null ? withRelayRule(value, storedUnits.get(key), "", true) : value] as const,
  );
  const edits = Object.fromEntries(settled.filter(([key, value]) => !sameUnit(storedUnits.get(key), value)));
  return { edits, created: withEdits(draft.created, edits) };
}

/**
 * An edit that was not kept, with the space it was typed for: the edit itself is gone when its name is shown. `relay`:
 * only this text of "How it reached you" was not kept, and the person can still read and copy it.
 */
export type DroppedEdit = { key: string; spaceId: string | null; relay?: string };

/** What a rebase did not keep: the edits by key, and those of them that differed in their relay text only. */
type NotKept = { dropped: string[]; relayOnly?: string[] };

/** What a rebase did not keep, with its spaces and texts, from the edits as they were typed. */
export function droppedEdits({ dropped, relayOnly = [] }: NotKept, edits: GroupEdits): DroppedEdit[] {
  return dropped.map((key) => {
    const edit = { key, spaceId: spaceOfUnit(key, edits[key]) };
    return relayOnly.includes(key) ? { ...edit, relay: relayOf(edits[key]) ?? "" } : edit;
  });
}

/** The edits of "Not kept: ..." with the next ones: a text the person typed stays among them until they dismiss it. */
export function withNotKept(known: readonly DroppedEdit[] = [], next: readonly DroppedEdit[]): DroppedEdit[] {
  const named = (edit: DroppedEdit) => next.some(({ key, relay }) => key === edit.key && (edit.relay === undefined || edit.relay === relay));
  return [...known.filter((edit) => !named(edit)), ...next];
}

/** True when the scope of `ctx` no longer allows this edit (spec 4.6, A-12, A-18). */
function scopeRefuses(key: string, value: unknown, ctx: GroupContext): boolean {
  const parsed = parseUnitKey(key);
  if (parsed === null) return true;
  if (parsed.kind === "override") return ctx.scope !== "PARTS";
  if (parsed.kind === "field" && parsed.group === "condition") return ctx.scope !== "PARTS";
  if (parsed.kind === "spaceField" && parsed.field === "spaceFees") return ctx.scope !== "PARTS";
  if (parsed.kind === "spaceField" && (parsed.field === "monthlyRent" || parsed.field === "availableFrom")) {
    return ctx.scope !== "WHOLE" && (value as { source?: unknown } | null)?.source === "OWNER_FORM";
  }
  return false;
}

const ENTRY_KINDS = new Set(["space", "hazard", "sharedItem", "spaceItem", "otherItem"]);

/**
 * The edit of a saved hazard whose draft space G1 removed: placed where the server keeps the hazard now (at asset level
 * when its stored space was removed, A-12; its own space when that space stays).
 */
function detachSavedHazard(parsed: ReturnType<typeof parseUnitKey>, value: unknown, saved: unknown, ctx: GroupContext): unknown {
  if (parsed?.kind !== "hazard" || saved === undefined || saved === null || value === null || typeof value !== "object") {
    return value;
  }
  const spaceId = (value as { spaceId?: unknown }).spaceId;
  if (typeof spaceId !== "string" || ctx.spaces.includes(spaceId)) return value;
  return { ...value, spaceId: (saved as { spaceId?: string | null }).spaceId ?? null };
}

/**
 * The user's choice for the list of risks as the stored list reads: "None seen", or its state. Null when "None seen"
 * meets a stored risk that the user has not removed, which stays.
 */
function riskListOver(edit: unknown, edits: GroupEdits, stored: ReadonlyMap<string, UnitValue>): Record<string, unknown> | null {
  const list = edit as Record<string, unknown>;
  if (list.state !== "VALUE") return { ...list, none: false };
  const left = [...stored.keys()].some((key) => parseUnitKey(key)?.kind === "hazard" && !Object.hasOwn(edits, key));
  return left ? null : { ...list, none: true };
}

/**
 * The draft over newer content (after a 409, a G1 removal or a scope switch): edits of units that no longer exist, of
 * a space G1 no longer has, or that the scope no longer allows are dropped and named in `dropped` ("Not kept: ...");
 * edits the newer content already holds are dropped silently. Of an owner statement it holds with another "How it reached
 * you", the user's text stays an edit when the statement names `viewerUserId` as the one who entered it. Over another
 * person's the box is closed (W16-45): the text is not kept and named. `waits`: the draft is in a conflict the user has
 * not settled, so nothing is said about its texts yet. An edit of `draft.newer` stays as it was typed.
 */
export function rebaseDraft<G extends ChecklistGroupPath>(
  draft: ChecklistDraft,
  group: G,
  content: ChecklistContent[G] | undefined,
  ctx: GroupContext,
  viewerUserId: string | null = null,
  waits = false,
): { edits: GroupEdits } & NotKept {
  const stored = unitsOfInput(group, inputOfContent(group, content, ctx));
  const metas = metaOfUnits(group, content);
  const created = new Set(draft.created);
  const edits: GroupEdits = {};
  const dropped: string[] = [];
  const relayOnly: string[] = [];
  for (const [key, typed] of Object.entries(editsOver(draft.edits, draft.touched, stored))) {
    if (!key.startsWith(`${group}/`)) continue;
    // A risk of the user's took back "None seen" or "Not checked": without the risk the choice must not come back.
    if (key === unitKey.hazardList && hasOwnRisk(draft.edits)) continue;
    const parsed = parseUnitKey(key);
    // A saved hazard of a space G1 no longer has stays, detached at asset level (A-12): its edits follow it there.
    const value = detachSavedHazard(parsed, typed, stored.get(key), ctx);
    const spaceId = spaceIdOfKey(key);
    const isEntry = parsed !== null && ENTRY_KINDS.has(parsed.kind);
    const exists = stored.has(key);
    if (isEntry && value === null && !exists) continue;
    const goneSpace = spaceId !== null && !(parsed?.kind === "space" ? exists || created.has(key) : ctx.spaces.includes(spaceId));
    const goneEntry = isEntry && !exists && !created.has(key);
    const itemSpace = (value as { spaceId?: unknown } | null)?.spaceId;
    // An other item goes with its space (A-12); a never-saved hazard of a removed space is not kept (the server
    // never saw it, so nothing detached it).
    const goneItemSpace =
      (parsed?.kind === "otherItem" || parsed?.kind === "hazard") &&
      typeof itemSpace === "string" &&
      !ctx.spaces.includes(itemSpace);
    if (goneSpace || goneEntry || goneItemSpace || scopeRefuses(key, value, ctx)) {
      dropped.push(key);
      continue;
    }
    const asTyped = waits || draft.newer?.includes(key) === true;
    if (key === unitKey.hazardList && !asTyped) {
      const list = riskListOver(value, draft.edits, stored);
      if (list === null) dropped.push(key);
      else if (!sameUnit(stored.get(key), list)) edits[key] = value;
      continue;
    }
    if (exists && !draft.newer?.includes(key) && sameUnit(stored.get(key), value)) continue;
    if (!exists || asTyped || !sameStatement(stored.get(key), value)) {
      edits[key] = value;
      continue;
    }
    const settled = withRelayRule(value, stored.get(key), viewerUserId ?? "", enteredBy(metas.get(key), viewerUserId));
    if (relayOf(value)?.trim() && !sameUnit(relayOf(value), relayOf(settled))) {
      dropped.push(key);
      relayOnly.push(key);
    }
    if (!sameUnit(stored.get(key), settled)) edits[key] = settled;
  }
  return { edits, dropped, ...(relayOnly.length > 0 && { relayOnly }) };
}

/** The touched parts of edits that stand over `stored` now; no key when no stored risk is among them. */
function touchedOf(edits: GroupEdits, stored: ReadonlyMap<string, UnitValue>): Pick<ChecklistDraft, "touched"> {
  const touched = touchedRisks(edits, stored);
  return Object.keys(touched).length > 0 ? { touched } : {};
}

/**
 * A group's draft after the answer to its save (survey-checklist AS-D4): the edits that were sent are stored and go;
 * what was typed since stays, on the answer's content and version. So does what was typed on a newer screen, also when
 * it reads as it was sent: the answer is older than what the user saw then. Null when nothing is left.
 */
export function draftAfterAnswer<G extends ChecklistGroupPath>(
  draft: ChecklistDraft | null,
  sent: SentEdits,
  group: G,
  answer: ChecklistView,
  viewerUserId: string | null = null,
): { draft: ChecklistDraft | null; dropped: DroppedEdit[] } {
  if (draft === null) return { draft: null, dropped: [] };
  const newer = draft.newer ?? [];
  const since = Object.fromEntries(
    Object.entries(draft.edits).filter(([key, value]) => newer.includes(key) || !(Object.hasOwn(sent.edits, key) && sameUnit(sent.edits[key], value))),
  );
  const content = answer.groups?.[group]?.content as ChecklistContent[G] | undefined;
  const ctx = contextOf(answer);
  const { edits, ...notKept } = rebaseDraft({ ...draft, edits: since }, group, content, ctx, viewerUserId);
  const names = droppedEdits(notKept, since);
  if (Object.keys(edits).length === 0) return { draft: null, dropped: names };
  const stored = unitsOfInput(group, inputOfContent(group, content, ctx));
  const created = withEdits(draft.created, edits).filter((key) => !stored.has(key));
  const known = Object.entries(draft.touched ?? {}).filter(([key]) => newer.includes(key) && Object.hasOwn(edits, key));
  const touched = { ...touchedOf(edits, stored).touched, ...Object.fromEntries(known) };
  const version = answer.groups?.[group]?.version ?? draft.version;
  return { draft: { version, edits, created, ...(Object.keys(touched).length > 0 && { touched }) }, dropped: names };
}

/**
 * A draft of another group after the user's G1 removal or scope switch (spec 6.2): rebased on the answer's content.
 * A draft typed on the version the screen showed moves to the answer's version; a draft already older than the screen
 * (an unresolved conflict) keeps its version, so its compare view stays until the user chooses "Save mine on top" or
 * "Discard mine".
 */
export function rebaseAfterCascade<G extends ChecklistGroupPath>(
  draft: ChecklistDraft,
  group: G,
  content: ChecklistContent[G] | undefined,
  ctx: GroupContext,
  screenVersion: number,
  answerVersion: number,
  viewerUserId: string | null = null,
): { draft: ChecklistDraft } & NotKept {
  const waits = draft.version !== screenVersion;
  const { edits, ...notKept } = rebaseDraft(draft, group, content, ctx, viewerUserId, waits);
  const version = waits ? draft.version : answerVersion;
  const stored = unitsOfInput(group, inputOfContent(group, content, ctx));
  return { draft: { version, edits, created: draft.created, ...touchedOf(edits, stored) }, ...notKept };
}

/**
 * The other groups' drafts after the user's G1 save removed a space or switched the scope (spec 6.2): each rebased on
 * the answer with `rebaseAfterCascade` against the newest version any of `screens` showed (the screen when the save
 * was sent and when its answer arrived), so a conflict that appeared meanwhile stays. Returns the dropped edits per group
 * ("Not kept: ...").
 */
export function rebaseOtherDrafts(
  store: Pick<DraftStore, "get" | "set">,
  keyOf: (group: ChecklistGroupPath) => DraftKey,
  screens: readonly (ChecklistView | null)[],
  answer: ChecklistView,
  viewerUserId: string | null = null,
): Partial<Record<ChecklistGroupPath, DroppedEdit[]>> {
  const ctx = contextOf(answer);
  const dropped: Partial<Record<ChecklistGroupPath, DroppedEdit[]>> = {};
  for (const group of CHECKLIST_GROUP_PATHS) {
    if (group === "identification") continue;
    const key = keyOf(group);
    const draft = readChecklistDraft(store.get(key) ?? "");
    if (draft === null) continue;
    const rebased = rebaseAfterCascade(
      draft,
      group,
      answer.groups?.[group]?.content,
      ctx,
      Math.max(0, ...screens.map((screen) => screen?.groups?.[group]?.version ?? 0)),
      answer.groups?.[group]?.version ?? draft.version,
      viewerUserId,
    );
    store.set(key, writeChecklistDraft(rebased.draft.version, rebased.draft.edits, rebased.draft.created, rebased.draft.touched));
    if (rebased.dropped.length > 0) dropped[group] = droppedEdits(rebased, draft.edits);
  }
  return dropped;
}
