import { todayInVietnam, vietnamDate } from "@/lib/format/vietnam-time";

import { type ChecklistProblems, type ChecklistRules, checkGroupInput, startedNumberPaths } from "../../schemas/checklist";
import { mayBecomePhoneNumber } from "../../schemas/checklist/space-code-policy";
import type {
  ChecklistContent,
  ChecklistCorrectionInput,
  ChecklistGroupPath,
  ChecklistInput,
  ChecklistSaveBody,
  ChecklistView,
} from "../../types";
import type { ChecklistUiError } from "../checklist-ui-error";
import { otherGroupVersions } from "./answer-merge";
import type { ChecklistDraft, SentEdits } from "./checklist-draft";
import { cascadeReasons, contextOf, type CorrectionReason, correctionReasons, g1Cascades, recordedUnder } from "./correction-rule";
import { type GroupContext, type GroupEdits, inputOfContent, saveBody, toGroupInput, type UnitValue, unitsOfInput } from "./group-input";
import { statedAsStored } from "./receiver-options";
import { sameUnit } from "./unit-equality";
import { unitPath } from "./unit-path";
import { parseUnitKey, unitKey } from "./units";

// Which edits of a group a save carries (survey-checklist AS-D2, AS-D5, AS-D6, AS-D7c): all of them when a person
// presses Save, after the page's checks and the question for a correction; by itself only those that need nobody.

/** One group as it is now: what the page shows, what was typed over it and the rules of the checks. */
export type GroupAtHand<G extends ChecklistGroupPath> = {
  group: G;
  view: ChecklistView;
  draft: ChecklistDraft | null;
  rules: ChecklistRules;
};

/** The rules of the checks for this viewer and visit, today. */
export const checklistRulesOf = (view: ChecklistView, viewerUserId: string): ChecklistRules => ({
  today: todayInVietnam(),
  arrivalDate: view.visit?.arrivedAt ? vietnamDate(view.visit.arrivedAt) : "",
  viewerUserId,
});

export type SavePlan = {
  group: ChecklistGroupPath;
  body: ChecklistSaveBody[ChecklistGroupPath];
  cascade: boolean;
  /** The edits that go, and no other. */
  sent: SentEdits;
};

export type PressedPlan<G extends ChecklistGroupPath> =
  | { kind: "nothing" }
  | { kind: "invalid"; problems: ChecklistProblems; input: ChecklistInput[G] }
  | { kind: "correction"; reasons: CorrectionReason[]; input: ChecklistInput[G] }
  | { kind: "send"; save: SavePlan; input: ChecklistInput[G] };

/** Why edits wait for the person, in the order in which the page says it (autosave spec, section 5). */
const HELD_ORDER = ["correction", "cascade", "risks", "group", "invalid", "number", "other"] as const;
export type HeldReason = (typeof HELD_ORDER)[number];
export type Held = { reason: HeldReason; count: number };

/** The edits of a save that the server refused: they are not sent again by themselves as they are. */
export type RefusedEdits = { kind: "correction" | "paths" | "group" | "final"; edits: GroupEdits };

/** The stored side of a group and the inputs that edits make of it. */
function groupOf<G extends ChecklistGroupPath>({ group, view, rules }: GroupAtHand<G>) {
  const content = view.groups?.[group]?.content as ChecklistContent[G] | undefined;
  const ctx: GroupContext = contextOf(view);
  const stored = unitsOfInput(group, inputOfContent(group, content, ctx));
  const inputWith = (edits: GroupEdits) => toGroupInput(group, content, edits, ctx);
  return {
    stored,
    inputWith,
    /** The page's checks; a statement or fix report left as stored keeps its receiver and relay basis (A-18). */
    problemsOf(input: ChecklistInput[G]): ChecklistProblems {
      const unchangedPaths = new Set<string>();
      for (const [key, value] of unitsOfInput(group, input)) {
        if (!statedAsStored(stored.get(key), value)) continue;
        const path = unitPath(group, input, key);
        if (path !== null) unchangedPaths.add(path);
      }
      return checkGroupInput(group, input, { ...rules, unchangedPaths });
    },
    reasonsOf: (input: ChecklistInput[G]) => correctionReasons(group, content, input, rules.viewerUserId, view.visit, ctx),
    /** The edits that change something. The list of risks is compared as it ends up: an edit of it says only its state. */
    unsettled(edits: GroupEdits): GroupEdits {
      const list = unitsOfInput(group, inputWith(edits)).get(unitKey.hazardList);
      return pick(edits, (key, value) => !sameUnit(stored.get(key), key === unitKey.hazardList ? list : value));
    },
  };
}

const pick = (edits: GroupEdits, keep: (key: string, value: UnitValue) => boolean): GroupEdits =>
  Object.fromEntries(Object.entries(edits).filter(([key, value]) => keep(key, value)));

const isEmpty = (edits: GroupEdits) => Object.keys(edits).length === 0;

/** True when `edits` holds `key` with this value. */
const holds = (edits: GroupEdits, key: string, value: UnitValue) => Object.hasOwn(edits, key) && sameUnit(edits[key], value);

/** True when both hold the same units with the same values. */
export const sameEdits = (a: GroupEdits, b: GroupEdits): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => holds(b, key, value));

function planOf<G extends ChecklistGroupPath>(
  { group, view, draft }: GroupAtHand<G> & { draft: ChecklistDraft },
  { input, edits, correction, cascade }: { input: ChecklistInput[G]; edits: GroupEdits; correction: ChecklistCorrectionInput | null; cascade: boolean },
): SavePlan {
  return {
    group,
    body: saveBody(group, input, { expectedVersion: draft.version, correction }, otherGroupVersions(view)),
    cascade,
    sent: { edits, created: draft.created.filter((key) => Object.hasOwn(edits, key)) },
  };
}

/** What a pressed Save does with the group: every edit goes, or the person is asked first. */
export function pressedPlan<G extends ChecklistGroupPath>(at: GroupAtHand<G>, correction: ChecklistCorrectionInput | null): PressedPlan<G> {
  const { group, view, draft, rules } = at;
  const page = groupOf(at);
  if (draft === null || isEmpty(page.unsettled(draft.edits))) return { kind: "nothing" };
  const input = page.inputWith(draft.edits);
  const problems = page.problemsOf(input);
  if (Object.keys(problems).length > 0) return { kind: "invalid", problems, input };
  const g1 = group === "identification" ? (input as ChecklistInput["identification"]) : null;
  const cascade = g1 !== null && g1Cascades(view, g1);
  if (correction === null) {
    const reasons = [...page.reasonsOf(input), ...(g1 !== null && cascade ? cascadeReasons(view, g1, rules.viewerUserId) : [])];
    if (reasons.length > 0) return { kind: "correction", reasons, input };
  }
  return { kind: "send", save: planOf({ ...at, draft }, { input, edits: draft.edits, correction, cascade }), input };
}

/**
 * The edits that hold these paths of a body: the one whose unit has the path, the entry rather than its list where both
 * do. `orphan`: a path belongs to none of them.
 */
function ownersOf<G extends ChecklistGroupPath>(group: G, input: ChecklistInput[G], keys: readonly string[], paths: readonly string[]) {
  const places = keys.flatMap((key) => {
    const path = unitPath(group, input, key);
    return path === null ? [] : [{ key, path }];
  });
  const owners = new Set<string>();
  let orphan = false;
  for (const path of paths) {
    const over = places.filter((place) => path === place.path || path.startsWith(`${place.path}.`));
    if (over.length === 0) orphan = true;
    else owners.add(over.reduce((a, b) => (b.path.length > a.path.length ? b : a)).key);
  }
  return { owners, orphan };
}

const isRiskEdit = (key: string) => {
  const kind = parseUnitKey(key)?.kind;
  return kind === "hazard" || kind === "hazardList";
};

/** The code of a space that may be a phone number still being typed; null for any other code. */
export function longCodeOf(space: UnitValue | undefined): string | null {
  const code = String((space as { code?: unknown } | null | undefined)?.code ?? "");
  return mayBecomePhoneNumber(code) ? code : null;
}

/** Every risk of a stored list was taken away and nobody said that there is none: the page does not say it for them. */
function risksWithoutAChoice(edits: GroupEdits, stored: ReadonlyMap<string, UnitValue>, input: ChecklistInput["safety"]): boolean {
  const had = [...stored.keys()].some((key) => parseUnitKey(key)?.kind === "hazard");
  return had && !Object.hasOwn(edits, unitKey.hazardList) && input.hazards.state === "VALUE" && (input.hazards.value ?? []).length === 0;
}

/**
 * What the page saves of a group by itself. `leaving`: the person leaves the group's page or puts the phone away;
 * `focused`: they are still in the group; `codesLeft`: by space, the long code with which they left its field; `refused`:
 * what the server did not take.
 * An edit that waits is taken out of the body, which then holds the stored value in its place.
 */
export function automaticPlan<G extends ChecklistGroupPath>(
  at: GroupAtHand<G>,
  gate: { leaving: boolean; focused: boolean; codesLeft: ReadonlyMap<string, string>; refused: RefusedEdits | null },
): { save: SavePlan | null; held: Held | null } {
  const { group, view, draft, rules } = at;
  // On another version the compare view speaks.
  if (draft === null || draft.version !== (view.groups?.[group]?.version ?? 0)) return { save: null, held: null };
  const page = groupOf(at);
  const edits = page.unsettled(draft.edits);
  const waiting = new Map<HeldReason, Set<string>>();
  let going = edits;
  const hold = (reason: HeldReason | null, waits: (key: string, value: UnitValue) => boolean) => {
    const held = pick(going, waits);
    if (isEmpty(held)) return;
    if (reason !== null) waiting.set(reason, new Set([...(waiting.get(reason) ?? []), ...Object.keys(held)]));
    going = pick(going, (key) => !Object.hasOwn(held, key));
  };
  const holdOnAProblem = () => {
    if (!isEmpty(going) && Object.keys(page.problemsOf(page.inputWith(going))).length > 0) hold("group", () => true);
  };

  const { refused } = gate;
  if (refused?.kind === "correction") hold("correction", (key, value) => holds(refused.edits, key, value));
  if (refused?.kind === "paths") hold("group", (key, value) => holds(refused.edits, key, value));

  // Each edit is asked about alone: what another edit does is not its doing.
  if (group === "identification") {
    hold("cascade", (key, value) => g1Cascades(view, page.inputWith({ [key]: value }) as ChecklistInput["identification"]));
  }
  hold("correction", (key, value) => page.reasonsOf(page.inputWith({ [key]: value })).length > 0);

  const input = page.inputWith(going);
  const { owners, orphan } = ownersOf(group, input, Object.keys(going), Object.keys(page.problemsOf(input)));
  if (orphan) hold("group", () => true);
  hold("invalid", (key) => owners.has(key));
  // A number that is still being typed waits as a complete one does. A text left as stored holds back no other edit.
  const complete = page.inputWith(going);
  const started = ownersOf(group, complete, Object.keys(going), startedNumberPaths(group, complete, rules)).owners;
  hold("number", (key) => started.has(key));
  // A code may hold many digits by right: a new one waits only until the person has left its field with it.
  if (group === "identification") {
    hold("number", (key, value) => {
      const code = parseUnitKey(key)?.kind === "space" ? longCodeOf(value) : null;
      return code !== null && code !== longCodeOf(page.stored.get(key)) && code !== gate.codesLeft.get(key);
    });
  }
  holdOnAProblem();

  const checked = Object.keys(going).length;
  if (gate.focused && !gate.leaving) {
    hold("other", (key, value) => recordedUnder(key, value, rules.viewerUserId, view.visit, page.stored.get(key)) !== null);
  }
  if (group === "safety") {
    if (risksWithoutAChoice(edits, page.stored, page.inputWith(edits) as ChecklistInput["safety"])) {
      waiting.set("risks", new Set(Object.keys(edits).filter(isRiskEdit)));
      hold(null, isRiskEdit);
    }
    // The list of risks is one statement: it goes whole or not at all.
    if (Object.keys(edits).some((key) => isRiskEdit(key) && !Object.hasOwn(going, key))) hold(null, isRiskEdit);
  }
  if (Object.keys(going).length < checked) holdOnAProblem();

  if (refused?.kind === "group" || refused?.kind === "final") {
    const nothingNew =
      Object.entries(going).every(([key, value]) => holds(refused.edits, key, value)) &&
      Object.entries(refused.edits).every(([key, value]) => holds(edits, key, value));
    if (nothingNew) hold("group", () => true);
  }

  const reason = HELD_ORDER.find((name) => waiting.has(name));
  const held = reason === undefined ? null : { reason, count: waiting.get(reason)?.size ?? 0 };
  if (isEmpty(going)) return { save: null, held };
  return { save: planOf({ ...at, draft }, { input: page.inputWith(going), edits: going, correction: null, cascade: false }), held };
}

/** What of a refused save waits for the person. `final`: the same body would only be refused again (AS-D7c). */
export function refusedEdits(save: SavePlan, error: ChecklistUiError, final: boolean): RefusedEdits {
  const { edits } = save.sent;
  if (final) return { kind: "final", edits };
  if (error.kind === "correction-required") return { kind: "correction", edits };
  if (error.kind === "validation") {
    const content = save.body.content as ChecklistInput[ChecklistGroupPath];
    const { owners } = ownersOf(save.group, content, Object.keys(edits), Object.keys(error.fieldErrors ?? {}));
    if (owners.size > 0) return { kind: "paths", edits: pick(edits, (key) => owners.has(key)) };
  }
  return { kind: "group", edits };
}

/** True when `view` holds what the body says: the save was stored, whatever became of its answer. */
export function bodyIsStored(save: Pick<SavePlan, "group" | "body">, view: ChecklistView): boolean {
  const { group, body } = save;
  const content = view.groups?.[group]?.content;
  const stored = unitsOfInput(group, inputOfContent(group, content, contextOf(view)));
  const sent = unitsOfInput(group, body.content as ChecklistInput[ChecklistGroupPath]);
  return stored.size === sent.size && [...sent].every(([key, value]) => stored.has(key) && sameUnit(stored.get(key), value));
}
