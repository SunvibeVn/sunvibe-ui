import type { ChecklistHazardInput } from "../../types";
import type { GroupEdits, UnitValue } from "./group-input";
import { sameUnit } from "./unit-equality";
import { parseUnitKey } from "./units";

// Which parts of a stored risk the user has touched (survey-checklist spec, amendment of 2026-12-24 for SV-465). The
// draft keeps the whole risk; a part that nobody touched follows the stored value, also a newer one.

/** The report is one part: facts of one person never go with the text of another. */
const PARTS = {
  description: ["description"],
  severity: ["severity"],
  space: ["spaceId"],
  link: ["previous"],
  report: ["status", "statusNote", "ownerReportedOn", "receivedByUserId", "relayBasis"],
} as const satisfies Record<string, readonly (keyof ChecklistHazardInput)[]>;

export type RiskPart = keyof typeof PARTS;

/** The touched parts of each edited stored risk, by unit key. */
export type TouchedParts = Readonly<Record<string, readonly RiskPart[]>>;

const FIELDS: Record<RiskPart, readonly string[]> = PARTS;

type Json = Record<string, unknown>;
type StoredUnits = ReadonlyMap<string, UnitValue>;

const ALL = Object.keys(PARTS) as RiskPart[];

const riskAt = (key: string, unit: unknown): Json | null =>
  parseUnitKey(key)?.kind === "hazard" && typeof unit === "object" ? (unit as Json | null) : null;

/** True when the user has added or edited a risk: a choice for the whole list before that is taken back. */
export const hasOwnRisk = (edits: GroupEdits): boolean => Object.entries(edits).some(([key, value]) => riskAt(key, value) !== null);

const partsApart = (risk: Json, other: Json | null): RiskPart[] =>
  other === null ? ALL : ALL.filter((part) => FIELDS[part].some((field) => !sameUnit(risk[field], other[field])));

/**
 * The parts in which each edited risk differs from the stored one, or from the one that `sent` carries: a value put back
 * while a save has no answer stays a change (AS-D4).
 */
export function touchedRisks(edits: GroupEdits, stored: StoredUnits, sent: GroupEdits | null = null): TouchedParts {
  const touched: Record<string, RiskPart[]> = {};
  for (const [key, value] of Object.entries(edits)) {
    const [risk, now] = [riskAt(key, value), riskAt(key, stored.get(key))];
    if (risk === null || now === null) continue;
    const apart = partsApart(risk, now);
    const since = sent !== null && Object.hasOwn(sent, key) ? partsApart(risk, riskAt(key, sent[key])) : [];
    touched[key] = ALL.filter((part) => apart.includes(part) || since.includes(part));
  }
  return touched;
}

/**
 * The edits over the stored units: of a risk only the touched parts are the user's. One whose touched parts are not
 * known stays whole.
 */
export function editsOver(edits: GroupEdits, touched: TouchedParts | undefined, stored: StoredUnits): GroupEdits {
  return Object.fromEntries(
    Object.entries(edits).map(([key, value]) => {
      const [risk, now, own] = [riskAt(key, value), riskAt(key, stored.get(key)), touched?.[key]];
      if (risk === null || now === null || own === undefined) return [key, value];
      const mine = own.flatMap((part) => FIELDS[part].map((field) => [field, risk[field]] as const));
      return [key, { ...risk, ...now, ...Object.fromEntries(mine) }];
    }),
  );
}
