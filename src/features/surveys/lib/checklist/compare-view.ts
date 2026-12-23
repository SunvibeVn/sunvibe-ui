import type { OwnerLeadsKey, OwnerLeadsTranslate } from "@/features/lead-shared";

import type { DroppedEdit } from "./checklist-draft";
import { relayOf } from "./receiver-options";
import { sameUnit } from "./unit-equality";
import { fieldOfKey, parseUnitKey, spaceOfUnit } from "./units";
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

export type CompareRow = { key: string; label: string; savedNow: string; yours: string };

/**
 * One row per edited unit: the value saved now (the newer read) and the user's edit (W16-27). An entry that stands under
 * another space on each side names the space beside each value. Two different texts on how a statement reached the person
 * are shown on both sides: they may be the only difference.
 */
export function compareRows(
  edits: Readonly<Record<string, unknown>>,
  stored: ReadonlyMap<string, unknown>,
  codes: ReadonlyMap<string, string>,
  t: OwnerLeadsTranslate,
): CompareRow[] {
  return Object.entries(edits).map(([key, value]) => {
    const saved = stored.get(key) ?? undefined;
    const relayDiffers = !sameUnit(relayOf(saved), relayOf(value));
    const said = (text: string, unit: unknown) => (relayDiffers ? withRelay(text, relayOf(unit), t) : text);
    const savedNow = said(anyUnitText(key, stored.has(key) ? stored.get(key) : undefined, t, "nothing"), saved);
    const yours = said(anyUnitText(key, value, t, "removed"), value);
    const savedIn = spaceOfUnit(key, saved);
    const typedIn = spaceOfUnit(key, value);
    if (saved !== undefined && value !== null && savedIn !== typedIn) {
      const place = (spaceId: string | null) => (spaceId === null ? t("checklist.fields.wholeProperty") : (codes.get(spaceId) ?? null));
      const beside = (spaceId: string | null, text: string) => [place(spaceId), text].filter((part) => part !== null).join(" · ");
      return { key, label: unitLabel(key, codes, t, null), savedNow: beside(savedIn, savedNow), yours: beside(typedIn, yours) };
    }
    return { key, label: unitLabel(key, codes, t, value === null ? savedIn : typedIn), savedNow, yours };
  });
}
