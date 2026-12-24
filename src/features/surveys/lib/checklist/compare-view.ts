import type { OwnerLeadsKey, OwnerLeadsTranslate } from "@/features/lead-shared";

import type { DroppedEdit } from "./checklist-draft";
import { type FixReport, fixReportText, ownerSaidText } from "./provenance-line";
import { relayOf } from "./receiver-options";
import { hasOwnRisk } from "./risk-edit-state";
import { sameUnit } from "./unit-equality";
import { fieldOfKey, parseUnitKey, spaceOfUnit, unitKey } from "./units";
import { unitText } from "./value-text";

// The compare view of a 409 and the "Not kept" list (survey-checklist spec 6.2): each unit the user edited, named by
// its space and field, with the newly saved value next to the user's.

type Json = Record<string, unknown>;

/**
 * "P1 · Area (m2)", "Shared kitchen", "Bed": the unit as the user knows it, never its ids. `spaceId`: the space it
 * stands under, which the key of a hazard or other item does not say (SV-073).
 */
export function unitLabel(
  key: string,
  codes: ReadonlyMap<string, string>,
  t: OwnerLeadsTranslate,
  spaceId: string | null = spaceOfUnit(key, null),
): string {
  const parsed = parseUnitKey(key);
  const space = spaceId === null ? null : (codes.get(spaceId) ?? null);
  let name: string;
  switch (parsed?.kind) {
    case "sharedItem":
    case "spaceItem":
      name = t(`checklist.values.items.${parsed.code as "BED"}`);
      break;
    case "otherItem":
      name = t("checklist.fields.otherItems");
      break;
    case "hazard":
      name = t("checklist.fields.hazards");
      break;
    case "space":
      name = codes.get(parsed.spaceId) ?? t("checklist.fields.spaces");
      break;
    case "override":
      name = `${t(`checklist.fields.${parsed.charge}` as OwnerLeadsKey)} (${t("checklist.terms.override")})`;
      break;
    default:
      name = t(`checklist.fields.${fieldOfKey(key) ?? ""}` as OwnerLeadsKey);
  }
  return space === null ? name : `${space} · ${name}`;
}

/** The text of any unit value, an entry included; "Removed" or "Nothing" for none. */
export function anyUnitText(key: string, value: unknown, t: OwnerLeadsTranslate, none: "removed" | "nothing"): string {
  if (value === undefined || (value === null && parseUnitKey(key)?.kind !== "field" && parseUnitKey(key)?.kind !== "spaceField")) {
    return t(none === "removed" ? "checklist.panel.removed" : "checklist.panel.nothing");
  }
  const parsed = parseUnitKey(key);
  const entry = (value ?? {}) as Json;
  const presence = entry.presence === "NO" ? t("checklist.values.yesNo.NO") : t("checklist.values.yesNo.YES");
  switch (parsed?.kind) {
    case "sharedItem":
    case "spaceItem":
      return `${t(`checklist.values.items.${parsed.code as "BED"}`)}: ${presence}`;
    case "otherItem":
      return `${String(entry.label ?? "")}: ${presence}`;
    case "hazard":
      return String(entry.description ?? "");
    case "space":
      return [entry.code, entry.location].filter(Boolean).join(" · ");
    case "hazardList": {
      const list = entry as { state?: string; none?: boolean };
      if (list.state === "VALUE") return list.none ? t("checklist.fields.hazardsNone") : t("checklist.fields.hazardsList");
      return unitText("hazards", value, t);
    }
    default:
      return unitText(fieldOfKey(key) ?? "", value, t);
  }
}

/** `text` with what "How it reached you" says, when it says something. */
const withRelay = (text: string, relay: string | null | undefined, t: OwnerLeadsTranslate) =>
  relay?.trim() ? t("checklist.values.withNote", { value: `${text} · ${t("checklist.receiver.relay")}`, note: relay }) : text;

/**
 * The items of "Not kept: ...", each with the space it was typed for and the text that alone was not kept. With such a
 * text each stands on its own line: the text can hold a comma, and it is there to be copied.
 */
export function notKeptText(dropped: readonly DroppedEdit[], codes: ReadonlyMap<string, string>, t: OwnerLeadsTranslate): string {
  return dropped.map(({ key, spaceId, relay }) => withRelay(unitLabel(key, codes, t, spaceId), relay, t)).join(dropped.some(({ relay }) => relay) ? "\n" : ", ");
}

/** The name of the person with this id, or null. */
type NameOf = (userId: string | null) => string | null;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;

const text = (value: unknown) => (typeof value === "string" ? value : null);

/** "Status note: Fixed"; null for a text that says nothing. */
const labelled = (label: OwnerLeadsKey, value: string | null | undefined, t: OwnerLeadsTranslate) =>
  value?.trim() ? t("checklist.values.withNote", { value: t(label), note: value }) : null;

const relayPart = (unit: unknown, t: OwnerLeadsTranslate) => labelled("checklist.receiver.relay", relayOf(unit), t);

/** What a risk says beside its description and space, where it differs from `other`; null: every part that says something. */
function riskParts(risk: Json, other: Json | null, nameOf: NameOf, t: OwnerLeadsTranslate): (string | null)[] {
  const differs = (...fields: string[]) => other === null || fields.some((field) => !sameUnit(risk[field], other[field]));
  const says = (field: string, nothing: string) => Boolean(risk[field]) && differs(field) && (other !== null || risk[field] !== nothing);
  const receiver = nameOf(text(risk.receivedByUserId));
  let report: (string | null)[] = [];
  if (differs("status", "statusNote", "ownerReportedOn", "receivedByUserId") && differs("ownerReportedOn", "receivedByUserId", "relayBasis")) {
    const line = fixReportText(risk as FixReport, receiver, t);
    report = line === null ? [labelled("checklist.receiver.label", receiver, t), relayPart(risk, t)] : [line];
  } else if (differs("relayBasis")) report = [relayPart(risk, t)];
  return [
    says("severity", "UNCLASSIFIED") ? labelled("checklist.fields.hazardSeverity", t(`checklist.values.severity.${risk.severity as "MINOR"}`), t) : null,
    says("status", "OPEN") ? labelled("checklist.fields.hazardStatus", t(`checklist.values.status.${risk.status as "OPEN"}`), t) : null,
    differs("statusNote") ? labelled("checklist.fields.hazardStatusNote", text(risk.statusNote), t) : null,
    ...report,
  ];
}

/** Where a value came from: "Measured", or what the owner said, when and to whom. */
function sourceParts(unit: Json, nameOf: NameOf, t: OwnerLeadsTranslate): (string | null)[] {
  if (!unit.source) return [];
  const name = nameOf(text(unit.receivedByUserId));
  const date = text(unit.confirmedOn);
  if (unit.source === "OWNER_STATED" && date) return [ownerSaidText({ date, name, relay: relayOf(unit) }, t)];
  return [t(`checklist.sources.${unit.source as "MEASURED"}`), labelled("checklist.receiver.label", name, t), relayPart(unit, t)];
}

/** What each side says beside its value, so that nothing is replaced that the view does not show (SV-465). */
function partsBeside(key: string, saved: unknown, yours: unknown, nameOf: NameOf, t: OwnerLeadsTranslate): { saved: (string | null)[]; yours: (string | null)[] } {
  const kind = parseUnitKey(key)?.kind;
  const [now, mine] = [isObject(saved) ? saved : null, isObject(yours) ? yours : null];
  if (now !== null && kind === "hazard") return { saved: riskParts(now, mine, nameOf, t), yours: mine === null ? [] : riskParts(mine, now, nameOf, t) };
  if (now !== null && kind === "space") {
    const described = (space: Json | null) => [labelled("checklist.fields.spaceDescription", text(space?.description), t)];
    return sameUnit(now.description, mine?.description) ? { saved: [], yours: [] } : { saved: described(now), yours: described(mine) };
  }
  const origin = ["source", "confirmedOn", "receivedByUserId"];
  if (now?.source && (mine === null || origin.some((field) => !sameUnit(now[field], mine[field])))) {
    return { saved: sourceParts(now, nameOf, t), yours: mine === null ? [] : sourceParts(mine, nameOf, t) };
  }
  if (sameUnit(relayOf(now), relayOf(mine))) return { saved: [], yours: [] };
  return { saved: [relayPart(now, t)], yours: [relayPart(mine, t)] };
}

/** The stored risks that go with the list when the user sets it to "Not checked": no edit of theirs names them. */
function risksGoneWithTheList(edits: Readonly<Record<string, unknown>>, stored: ReadonlyMap<string, unknown>): [string, null][] {
  const list = edits[unitKey.hazardList] as { state?: string } | undefined;
  if (list === undefined || list.state === "VALUE") return [];
  return [...stored.keys()].filter((key) => parseUnitKey(key)?.kind === "hazard" && !Object.hasOwn(edits, key)).map((key) => [key, null]);
}

/** The user's edits without a choice for the list of risks that a risk of theirs took back. */
const withoutTakenBack = (edits: Readonly<Record<string, unknown>>) =>
  hasOwnRisk(edits) ? Object.fromEntries(Object.entries(edits).filter(([key]) => key !== unitKey.hazardList)) : edits;

/** The stored "None seen" (or another recorded choice) that a new risk of the user replaces. */
function listReplacedByARisk(
  edits: Readonly<Record<string, unknown>>,
  stored: ReadonlyMap<string, unknown>,
  created: readonly string[],
): [string, Json][] {
  const list = stored.get(unitKey.hazardList) as { state?: string; none?: boolean } | undefined;
  const says = list !== undefined && list.state !== "UNKNOWN" && (list.state !== "VALUE" || list.none === true);
  const adds = hasOwnRisk(Object.fromEntries(created.map((key) => [key, edits[key] ?? null])));
  return says && adds ? [[unitKey.hazardList, { state: "VALUE", naReason: null, none: false }]] : [];
}

export type CompareRow = { key: string; label: string; savedNow: string; yours: string };

/**
 * One row per edited unit: the value saved now (the newer read) and the user's edit (W16-27). An entry that stands under
 * another space on each side names the space beside each value. Whatever else differs is named too: "Save mine on top"
 * replaces nothing that is not shown here (SV-465).
 */
export function compareRows(
  typed: Readonly<Record<string, unknown>>,
  stored: ReadonlyMap<string, unknown>,
  codes: ReadonlyMap<string, string>,
  t: OwnerLeadsTranslate,
  nameOf: NameOf = () => null,
  created: readonly string[] = [],
): CompareRow[] {
  const edits = withoutTakenBack(typed);
  return [...Object.entries(edits), ...risksGoneWithTheList(edits, stored), ...listReplacedByARisk(edits, stored, created)].map(([key, edit]) => {
    // Without a risk of the user's the choice "seen" says that there is none.
    const value = key === unitKey.hazardList ? { none: true, ...(edit as Json) } : edit;
    const saved = stored.get(key) ?? undefined;
    const beside = partsBeside(key, saved, value, nameOf, t);
    const joined = (value: string, parts: (string | null)[]) => [value, ...parts].filter((part) => part !== null).join(" · ");
    const savedNow = joined(anyUnitText(key, stored.has(key) ? stored.get(key) : undefined, t, "nothing"), beside.saved);
    const yours = joined(anyUnitText(key, value, t, "removed"), beside.yours);
    const savedIn = spaceOfUnit(key, saved);
    const typedIn = spaceOfUnit(key, value);
    if (saved !== undefined && value !== null && savedIn !== typedIn) {
      const place = (spaceId: string | null) => (spaceId === null ? t("checklist.fields.wholeProperty") : (codes.get(spaceId) ?? null));
      const at = (spaceId: string | null, value: string) => [place(spaceId), value].filter((part) => part !== null).join(" · ");
      return { key, label: unitLabel(key, codes, t, null), savedNow: at(savedIn, savedNow), yours: at(typedIn, yours) };
    }
    return { key, label: unitLabel(key, codes, t, value === null ? savedIn : typedIn), savedNow, yours };
  });
}
