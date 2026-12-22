"use client";

import { useTranslations } from "next-intl";
import { type FocusEventHandler, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { LeadUiError } from "../lib/lead-ui-error";

type HistoryFailureNoticeProps = {
  text: string;
  error: LeadUiError;
  /** Settles when the read ended; the notice goes away when it worked. */
  onRetry(): Promise<void>;
  onFocus: FocusEventHandler<HTMLButtonElement>;
  onBlur: FocusEventHandler<HTMLButtonElement>;
};

/** The newest entries could not be read (SV-055): what that means, the support code and a retry. */
export function HistoryFailureNotice({ text, error, onRetry, onFocus, onBlur }: HistoryFailureNoticeProps) {
  const t = useTranslations("OwnerLeads");
  const [running, setRunning] = useState(false);
  const [tries, setTries] = useState(0);

  const again = async () => {
    if (running) return;
    setRunning(true);
    await onRetry();
    setRunning(false);
    setTries((count) => count + 1);
  };

  return (
    <div className="mt-3 space-y-3">
      {/* A new alert after every try, so that a second failure is read out too. */}
      <Alert key={tries} tone="error">
        <p>{text}</p>
        {error.correlationId !== undefined && (
          <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: error.correlationId })}</p>
        )}
      </Alert>
      {/* Not `disabled` while it runs: a disabled button loses the focus. */}
      <Button
        variant="secondary"
        className="px-4! py-2! aria-disabled:cursor-progress"
        aria-disabled={running || undefined}
        aria-busy={running || undefined}
        onFocus={onFocus}
        onBlur={onBlur}
        onClick={() => void again()}
      >
        {running ? t("history.loading") : t("errors.retry")}
      </Button>
    </div>
  );
}
