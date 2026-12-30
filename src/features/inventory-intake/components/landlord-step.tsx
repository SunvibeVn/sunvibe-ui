"use client";

import { useTranslations } from "next-intl";
import { type Dispatch, type SetStateAction, useCallback, useLayoutEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format/vietnam-time";
import { usePageHide } from "@/lib/use-page-hide";

import { paperState, type StepMode, takesEvidence } from "../lib/intake-steps";
import { EMPTY_EVIDENCE, type EvidenceValues } from "../lib/landlord-evidence-form";
import { DOCUMENT_TYPE_LABEL, paperStateText } from "../lib/paper-owner-text";

import { useIntake } from "./intake-context";
import { LandlordEvidenceForm } from "./landlord-evidence-form";
import { LandlordRecordSection } from "./landlord-record-section";
import { Fact, StepCard } from "./step-card";

/**
 * The landlord's paper: where it stands, what this lead recorded, and the form (paper-owner spec PU-1, PU-2). What is typed
 * lives here, in memory alone, so a read that moves the evidence to "waiting" does not take the text away.
 */
export function LandlordStep({ mode }: { mode: StepMode }) {
  const t = useTranslations("InventoryIntake");
  const { block, busy } = useIntake();
  const [values, setValues] = useState(EMPTY_EVIDENCE);
  /** Opened by a press, or typed in: it stays open when the evidence moves to "waiting". */
  const [opened, setOpened] = useState(false);
  /** The server closed the paper path: each further try would only count against the Sale's attempts. */
  const [closed, setClosed] = useState(false);

  const forget = useCallback(() => {
    setValues(EMPTY_EVIDENCE);
    setOpened(false);
  }, []);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away: a name or a phone must not come back with Back.
  useLayoutEffect(() => forget, [forget]);

  const state = paperState(block);
  const { label, detail, next } = paperStateText(block);
  const { documentType, documentDate } = block.paperOwner ?? {};
  const takes = mode === "act" && takesEvidence(block);
  const open = state !== "CHECK_REQUIRED" || opened;
  /** The state asks for evidence and the server says that it takes none here: the paper path is closed. */
  const refusesAll = mode === "act" && block.takesEvidence === false && takesEvidence({ ...block, takesEvidence: undefined });
  const change: Dispatch<SetStateAction<EvidenceValues>> = (next) => {
    setValues(next);
    setOpened(true);
  };

  return (
    <StepCard title={t("landlord.title")}>
      <div className="space-y-1 text-sm text-slate-700">
        <p>
          <Badge tone="info" wrap>
            {t(label)}
          </Badge>
        </p>
        {detail !== null && <p>{t(detail)}</p>}
        <p>{t(next)}</p>
      </div>
      {documentType && (
        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label={t("landlord.record.document")}>{t(DOCUMENT_TYPE_LABEL[documentType])}</Fact>
          {documentDate && <Fact label={t("landlord.record.documentDate")}>{formatDate(documentDate)}</Fact>}
        </dl>
      )}
      {(state !== "NONE" || block.result) && <LandlordRecordSection />}
      {((takes && closed) || (refusesAll && open)) && <p className="text-sm text-slate-700">{t("landlord.form.closed")}</p>}
      {takes && !closed && !open && (
        <Button variant="secondary" disabled={busy} onClick={() => setOpened(true)}>
          {t("landlord.form.again")}
        </Button>
      )}
      {takes && !closed && open && (
        <LandlordEvidenceForm values={values} onChange={change} onRecorded={forget} onClosed={() => setClosed(true)} focusOnOpen={opened} />
      )}
    </StepCard>
  );
}
