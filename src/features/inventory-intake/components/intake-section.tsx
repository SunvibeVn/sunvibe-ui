"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useLayoutEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { intakeRoute } from "../lib/intake-routes";
import { READINESS_STATE_LABEL } from "../lib/labels";
import { statusKey } from "../lib/paper-owner-text";
import { asksForWithdrawals, sectionAfter, type SectionView } from "../lib/section-visibility";
import { getIntakeBlock } from "../services/intake-api";

import { LandlordWithdrawalPanel } from "./landlord-withdrawal-panel";
import { Fact } from "./step-card";
import { useLandlordWithdrawals } from "./use-landlord-withdrawals";
import { usePageRestore } from "./use-page-restore";

type SectionProps = {
  leadId: string;
  /** The block is read again when this changes: the lead's version. */
  refreshKey: number | undefined;
  /** A withdrawal was refused because this person can no longer see the lead: nothing was stored, and nothing of the lead may stay. */
  onLeadGone?(): void;
};

/** `withdrawalAlone`: the block is a 404, so at most a landlord's withdrawal can still be recorded (PL-8). */
type Read = { view: SectionView; withdrawalAlone: boolean };

const NOTHING_READ: Read = { view: { kind: "hidden" }, withdrawalAlone: false };

/**
 * The intake on the lead detail, with the link to its page. A 404 hides it (U-7): nothing of the intake shows while the
 * switch is off, and the section then stands only where a landlord's withdrawal can be recorded (BR-30, PU-5).
 */
export function IntakeSection({ leadId, refreshKey, onLeadGone }: SectionProps) {
  const t = useTranslations("InventoryIntake");
  const [read, setRead] = useState(NOTHING_READ);
  const { view, withdrawalAlone } = read;
  const [attempt, setAttempt] = useState(0);
  const again = useCallback(() => setAttempt((count) => count + 1), []);
  const withdrawals = useLandlordWithdrawals(leadId, view.kind === "ready" || withdrawalAlone, read);
  const headingId = useId();

  useEffect(() => {
    let dropped = false;
    void getIntakeBlock(leadId).then((result) => {
      if (!dropped) setRead({ view: sectionAfter(result), withdrawalAlone: asksForWithdrawals(result) });
    });
    return () => {
      dropped = true;
    };
  }, [leadId, refreshKey, attempt]);
  usePageRestore(again);

  // Next keeps this route hidden (Activity): what it showed is forgotten, as on the lead itself (BR-1).
  useLayoutEffect(() => () => setRead(NOTHING_READ), []);

  // A press that was refused for good takes the offer away; the section stays to say that nothing was stored.
  if (view.kind === "hidden" && withdrawals.offer === null && withdrawals.failed === null && withdrawals.said === null) return null;
  const propertyCode = view.kind === "ready" ? (view.block.result?.propertyCode ?? view.block.earlierResult?.propertyCode) : null;
  const readiness = view.kind === "ready" ? view.block.readiness?.state : undefined;

  return (
    <section
      id="inventory-intake"
      aria-labelledby={headingId}
      className="scroll-mt-2 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("section.title")}
      </h2>
      {view.kind === "error" ? (
        <div className="space-y-3">
          <Alert tone="error">
            <p>{t("section.loadFailed")}</p>
            {view.correlationId !== undefined && (
              <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: view.correlationId })}</p>
            )}
          </Alert>
          <Button variant="secondary" onClick={again}>
            {t("section.retry")}
          </Button>
        </div>
      ) : view.kind === "ready" ? (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            <Fact label={t("section.status")}>
              <Badge tone="info">{t(statusKey(view.block))}</Badge>
            </Fact>
            {propertyCode && <Fact label={t("section.property")}>{propertyCode}</Fact>}
            {readiness && readiness !== "NONE" && <Fact label={t("section.readiness")}>{t(READINESS_STATE_LABEL[readiness])}</Fact>}
          </dl>
          {view.block.gate?.ready !== true && !view.block.result && <p className="text-sm text-slate-600">{t("section.closed")}</p>}
          <Link
            href={intakeRoute(leadId)}
            prefetch={false}
            className="inline-flex text-sm font-semibold text-violet-700 hover:text-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
          >
            {t("section.open")}
          </Link>
        </>
      ) : null}
      <LandlordWithdrawalPanel leadId={leadId} withdrawals={withdrawals} reload={again} onLeadGone={onLeadGone} />
    </section>
  );
}
