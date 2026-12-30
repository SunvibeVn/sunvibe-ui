"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { usePageHide } from "@/lib/use-page-hide";

import { EMPTY_EVIDENCE } from "../lib/landlord-evidence-form";

import { useIntake } from "./intake-context";
import { LandlordEvidenceForm } from "./landlord-evidence-form";
import { StepCard } from "./step-card";

/**
 * Moves an open intake of an account to the landlord's paper, one way (BR-31, P8-D16). It says what ends before the form
 * opens; once the evidence is recorded the block is on paper and its own steps take over. What is typed lives here alone.
 */
export function PaperOfferSection() {
  const t = useTranslations("InventoryIntake");
  const { busy } = useIntake();
  const [values, setValues] = useState(EMPTY_EVIDENCE);
  const [opened, setOpened] = useState(false);
  /** The server closed the paper path: each further try would only count against the Sale's attempts. */
  const [closed, setClosed] = useState(false);
  const endsRef = useRef<HTMLParagraphElement>(null);

  const forget = useCallback(() => {
    setValues(EMPTY_EVIDENCE);
    setOpened(false);
  }, []);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away: a name or a phone must not come back with Back.
  useLayoutEffect(() => forget, [forget]);
  // The button that was pressed is gone: what ends is read out before the first field.
  useEffect(() => {
    if (opened) endsRef.current?.focus();
  }, [opened]);

  return (
    <StepCard title={t("landlord.offer.title")}>
      {closed ? (
        <p className="text-sm text-slate-700">{t("landlord.form.closed")}</p>
      ) : opened ? (
        <>
          <p ref={endsRef} tabIndex={-1} className="text-sm text-slate-700 focus:outline-none">
            {t("landlord.offer.ends")}
          </p>
          <LandlordEvidenceForm values={values} onChange={setValues} onRecorded={forget} onClosed={() => setClosed(true)} focusOnOpen={false} />
        </>
      ) : (
        <>
          <p className="text-sm text-slate-700">{t("landlord.offer.choice")}</p>
          <Button variant="secondary" disabled={busy} onClick={() => setOpened(true)}>
            {t("landlord.offer.open")}
          </Button>
        </>
      )}
    </StepCard>
  );
}
