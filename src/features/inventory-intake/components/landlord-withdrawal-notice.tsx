"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { Alert } from "@/components/ui/alert";

import type { StoppedLine, WithdrawalSaid } from "../lib/landlord-withdrawal-model";

import { IntakeMessage } from "./intake-message";

/** What became of a recorded or refused withdrawal; it also stands where nothing can be recorded any more. */
export function LandlordWithdrawalNotice({ said }: { said: WithdrawalSaid }) {
  return said.kind === "stopped" ? <StoppedNotice lines={said.lines} /> : <IntakeMessage value={said.message} />;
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
