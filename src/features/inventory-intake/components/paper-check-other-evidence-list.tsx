"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { Button } from "@/components/ui/button";

import type { PaperCheckContext } from "../types";

type PaperCheckOtherEvidenceListProps = {
  others: NonNullable<PaperCheckContext["otherEvidence"]>;
  disabled: boolean;
  /** Reads the evidence with this id in place of the one on screen; the server logs each look. */
  onRead(proofId: string): void;
};

/**
 * The lead's evidence beside the one on screen: what waits, and acceptances that were not cancelled. It names nobody, because
 * nobody has looked at it yet.
 */
export function PaperCheckOtherEvidenceList({ others, disabled, onRead }: PaperCheckOtherEvidenceListProps) {
  const t = useTranslations("InventoryIntake");
  const id = useId();
  if (others.length === 0) return null;
  return (
    <div>
      <h3 id={id} className="text-sm font-semibold text-slate-900">
        {t("paperCheck.other.title")}
      </h3>
      <ul aria-labelledby={id} className="mt-1 space-y-2 text-sm text-slate-700">
        {others.map(
          ({ proofId, accepted, onCurrentIntake }) =>
            proofId !== undefined && (
              <li key={proofId} className="flex flex-wrap items-center gap-3">
                <span id={`${id}-${proofId}`}>
                  {t(`paperCheck.other.${accepted === true ? "accepted" : "waiting"}.${onCurrentIntake === true ? "current" : "earlier"}`)}
                </span>
                <Button variant="secondary" disabled={disabled} aria-describedby={`${id}-${proofId}`} onClick={() => onRead(proofId)}>
                  {t("paperCheck.other.read")}
                </Button>
              </li>
            ),
        )}
      </ul>
    </div>
  );
}
