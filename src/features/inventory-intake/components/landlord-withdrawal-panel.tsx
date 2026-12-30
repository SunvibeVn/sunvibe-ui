"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useId, useLayoutEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { todayInVietnam } from "@/lib/format/vietnam-time";
import { usePageHide } from "@/lib/use-page-hide";

import type { IntakeMessage as Message } from "../lib/intake-command";
import { newWithdrawal, type WithdrawalProblems, type WithdrawalValues } from "../lib/landlord-withdrawal-form";
import { isNotFound, stoppedLines, type WithdrawalEnd, withdrawalEnd, withdrawalRefusal } from "../lib/landlord-withdrawal-model";
import { recordLandlordWithdrawal } from "../services/landlord-api";
import type { LandlordWithdrawalInput } from "../types";

import { useIntakeAround } from "./intake-context";
import { LandlordWithdrawalForm } from "./landlord-withdrawal-form";
import { LandlordWithdrawalNotice } from "./landlord-withdrawal-notice";
import { LandlordWithdrawalsList } from "./landlord-withdrawals-list";
import { StepCard } from "./step-card";
import type { LandlordWithdrawalsState } from "./use-landlord-withdrawals";

type LandlordWithdrawalPanelProps = {
  leadId: string;
  withdrawals: LandlordWithdrawalsState;
  /** Reads the block of the page around: a withdrawal was stored, may have been, or was refused because the lead moved. */
  reload(): unknown;
  /**
   * After a press the server knows no such lead for this person any more: the page around forgets it, and says what became
   * of the withdrawal when one was sent. It can come after the page was left.
   */
  onLeadGone?(withdrawal?: WithdrawalEnd): void;
  /** "Everything" is about an earlier landlord of this lead, whom the person opened on this page. */
  earlierRecord?: boolean;
};

/**
 * Staff record that a landlord withdraws (BR-30, PU-5), on the intake page and in the lead's section, also while the intake
 * is off. It is not there for whoever may record nothing; after a refusal it still says what became of the press.
 */
export function LandlordWithdrawalPanel({ leadId, withdrawals, reload, onLeadGone, earlierRecord = false }: LandlordWithdrawalPanelProps) {
  const t = useTranslations("InventoryIntake");
  const busy = useIntakeAround()?.busy === true;
  const { offer, failed, read, said, say, visit } = withdrawals;
  /** Null while the form is closed. */
  const [values, setValues] = useState<WithdrawalValues | null>(null);

  const forget = useCallback(() => setValues(null), []);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away.
  useLayoutEffect(() => forget, [forget]);

  const send = async (input: LandlordWithdrawalInput): Promise<WithdrawalProblems> => {
    const mine = visit();
    const everything = input.scope === "LANDLORD";
    say(null);
    const result = await recordLandlordWithdrawal(leadId, input);
    const notFound = isNotFound(result);
    const refusal = result.ok ? null : withdrawalRefusal(result, everything);
    const leadGone = () => {
      if (mine === visit() && refusal?.kind === "message") say({ kind: "refused", message: refusal.message });
      onLeadGone?.(withdrawalEnd(result));
    };
    // For one property this answer has no other cause, so the lead goes at once, and what was typed also behind a left page.
    if (notFound && !everything && onLeadGone !== undefined) {
      leadGone();
      return {};
    }
    // The page was left: each look at a lead is logged, and nobody asks for one now.
    if (mine !== visit()) return {};
    if (result.ok) {
      setValues(null);
      say({ kind: "stopped", lines: stoppedLines(result.data, everything) });
      reload();
      if ((await read()) && mine === visit()) leadGone();
      return {};
    }
    if (refusal === null || refusal.kind === "session") return {};
    if (refusal.kind === "day") return { toldOn: "invalid" };
    // First what can be recorded now: the button names it, and the next press sends it.
    // Of a stop of everything "not found" can speak of the evidence alone: the read, which names none, tells the two apart.
    const readNoLead = await read();
    if (mine !== visit()) return {};
    if (readNoLead && onLeadGone !== undefined) {
      leadGone();
      return {};
    }
    say({ kind: "refused", message: refusal.message });
    reload();
    return {};
  };

  if (offer === null && failed === null && said === null) return null;
  return (
    <PanelFrame title={t("withdrawal.title")}>
      {said !== null && <LandlordWithdrawalNotice said={said} />}
      {failed !== null && (
        <div className="space-y-3">
          <FailedRead value={failed} />
          <Button variant="secondary" onClick={() => void read().then((noLead) => (noLead ? onLeadGone?.() : undefined))}>
            {t("withdrawal.retry")}
          </Button>
        </div>
      )}
      {earlierRecord && Boolean(offer?.everything) && <p className="text-sm text-slate-700">{t("withdrawal.earlierRecord")}</p>}
      {offer !== null &&
        (values === null ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              say(null);
              setValues(newWithdrawal(todayInVietnam()));
            }}
          >
            {t("withdrawal.open")}
          </Button>
        ) : (
          <LandlordWithdrawalForm
            offer={offer}
            values={values}
            onChange={(change) => setValues((before) => (before === null ? before : { ...before, ...change }))}
            send={send}
          />
        ))}
      {offer !== null && offer.recorded !== null && <LandlordWithdrawalsList recorded={offer.recorded} />}
    </PanelFrame>
  );
}

/** A panel of its own on the intake page; a part of the lead's section, one heading lower, on the lead page. */
function PanelFrame({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  if (useIntakeAround() !== null) return <StepCard title={title}>{children}</StepCard>;
  return (
    <section aria-labelledby={headingId} className="space-y-3 border-t border-slate-200 pt-3">
      <h3 id={headingId} className="text-sm font-semibold text-slate-900">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A read that failed by itself: nobody pressed anything, so it does not take the focus. */
function FailedRead({ value }: { value: Message }) {
  const t = useTranslations("InventoryIntake");
  return (
    <Alert tone="error">
      <p>{t(value.key)}</p>
      {value.correlationId !== undefined && (
        <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: value.correlationId })}</p>
      )}
    </Alert>
  );
}
