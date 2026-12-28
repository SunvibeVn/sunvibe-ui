"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { todayInVietnam } from "@/lib/format/vietnam-time";

import type { IntakeMessage as Message } from "../lib/intake-command";
import { newWithdrawal, type WithdrawalProblems, type WithdrawalValues } from "../lib/landlord-withdrawal-form";
import { type StoppedLine, stoppedLines, withdrawalRefusal } from "../lib/landlord-withdrawal-model";
import { recordLandlordWithdrawal } from "../services/landlord-api";
import type { LandlordWithdrawalInput } from "../types";

import { useIntakeAround } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { LandlordWithdrawalForm } from "./landlord-withdrawal-form";
import { LandlordWithdrawalsList } from "./landlord-withdrawals-list";
import { StepCard } from "./step-card";
import type { LandlordWithdrawalsState } from "./use-landlord-withdrawals";
import { usePageHide } from "./use-page-hide";

type LandlordWithdrawalPanelProps = {
  leadId: string;
  withdrawals: LandlordWithdrawalsState;
  /** Reads the block of the page around: a withdrawal was stored, may have been, or was refused because the lead moved. */
  reload(): unknown;
};

/** What became of the last press. */
type Said = { kind: "stopped"; lines: StoppedLine[] } | { kind: "refused"; message: Message };

/**
 * Staff record that a landlord withdraws (BR-30, PU-5), on the intake page and in the lead's section, also while the intake
 * is off. It is not there for whoever may record nothing; after a refusal it still says what became of the press.
 */
export function LandlordWithdrawalPanel({ leadId, withdrawals, reload }: LandlordWithdrawalPanelProps) {
  const t = useTranslations("InventoryIntake");
  const busy = useIntakeAround()?.busy === true;
  const { offer, failed, read } = withdrawals;
  /** Null while the form is closed. */
  const [values, setValues] = useState<WithdrawalValues | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  /** How often the page was left: a command that answers after that shows nothing. */
  const left = useRef(0);

  const forget = useCallback(() => {
    left.current += 1;
    setValues(null);
    setSaid(null);
  }, []);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away.
  useLayoutEffect(() => forget, [forget]);

  const send = async (input: LandlordWithdrawalInput): Promise<WithdrawalProblems> => {
    const visit = left.current;
    const everything = input.scope === "LANDLORD";
    setSaid(null);
    const result = await recordLandlordWithdrawal(leadId, input);
    if (result.ok) {
      if (visit === left.current) {
        setValues(null);
        setSaid({ kind: "stopped", lines: stoppedLines(result.data, everything) });
        void read();
      }
      reload();
      return {};
    }
    const refusal = withdrawalRefusal(result, everything);
    if (refusal.kind === "day") return { toldOn: "invalid" };
    if (refusal.kind === "session" || visit !== left.current) return {};
    // First what can be recorded now: the button names it, and the next press sends it.
    await read();
    if (visit === left.current) setSaid({ kind: "refused", message: refusal.message });
    reload();
    return {};
  };

  if (offer === null && failed === null && said === null) return null;
  return (
    <PanelFrame title={t("withdrawal.title")}>
      {said?.kind === "stopped" && <StoppedNotice lines={said.lines} />}
      {said?.kind === "refused" && <IntakeMessage value={said.message} />}
      {failed !== null && (
        <div className="space-y-3">
          <FailedRead value={failed} />
          <Button variant="secondary" onClick={() => void read()}>
            {t("withdrawal.retry")}
          </Button>
        </div>
      )}
      {offer !== null &&
        (values === null ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setSaid(null);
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

/** What stopped, line by line. It takes the focus of the form that is gone, so it is seen and read out. */
function StoppedNotice({ lines }: { lines: StoppedLine[] }) {
  const t = useTranslations("InventoryIntake");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
    ref.current?.focus({ preventScroll: true });
  }, [lines]);
  return (
    <div ref={ref} tabIndex={-1} className="focus:outline-none">
      <Alert tone="success">
        <p>{t("withdrawal.stopped.recorded")}</p>
        {lines.map(({ key, count }) => (
          <p key={key}>{t(key, { count: count ?? 0 })}</p>
        ))}
      </Alert>
    </div>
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
