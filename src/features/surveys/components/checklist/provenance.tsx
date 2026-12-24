"use client";

import { useTranslations } from "next-intl";

import { formatProvenance, provenanceLine, type ProvenanceUnit } from "../../lib/checklist/provenance-line";
import type { ChecklistUnitMeta } from "../../types";

import { useChecklistPage } from "./checklist-context";

type ProvenanceProps = {
  unit: ProvenanceUnit;
  meta: ChecklistUnitMeta | null | undefined;
  /** The line of a risk's fix report, beside where the risk itself comes from (W16-45). */
  report?: string | null;
};

/** The provenance lines of a stored unit (survey-checklist spec 6.2); nothing for a unit never filled. */
export function Provenance({ unit, meta, report = null }: ProvenanceProps) {
  const t = useTranslations("OwnerLeads");
  const { view } = useChecklistPage();
  const [origin, ...rest] = formatProvenance(provenanceLine(unit, meta, view.visit, view.corrections ?? []), t);
  const lines = [origin, report, ...rest].filter((line) => typeof line === "string");
  if (lines.length === 0) return null;
  return (
    <div className="space-y-0.5 text-xs text-slate-500">
      {lines.map((line) => (
        <p key={line} className="break-words">
          {line}
        </p>
      ))}
    </div>
  );
}
