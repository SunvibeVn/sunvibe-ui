"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { UnsureAnswer } from "@/features/lead-shared/client";

type UnsureNoticeProps = {
  answer: UnsureAnswer;
  /** The message, to take the focus after an answer. */
  ref?: Ref<HTMLDivElement>;
};

/**
 * What a form of the agreement says when its answer does not tell what became of the command (SV-523, S9b-D15): the
 * server was busy, with the time to wait; or nobody can tell whether the change was saved, with the page read again since,
 * or "Reload" while it could not be read, said again after each read that fails. Nothing for any other answer.
 */
export function UnsureNotice({ answer, ref }: UnsureNoticeProps) {
  const t = useTranslations("BrokerageAgreement");
  const { outcome, reload, reloading, failures } = answer;
  if (outcome === null) return null;

  return (
    <div ref={ref} tabIndex={-1} className="outline-none">
      {/* A new alert after a "Reload" that failed: an unchanged one would not be read out again. */}
      <Alert key={failures} tone="error">
        {outcome.kind === "busy" ? (
          <p>{t("unsure.busy", outcome.wait)}</p>
        ) : (
          <>
            <p>{t(outcome.read ? "unsure.unknown" : "unsure.unread")}</p>
            {outcome.correlationId !== undefined && <p className="mt-1 text-xs">{t("stop.supportCode", { code: outcome.correlationId })}</p>}
            {!outcome.read && (
              <Button
                variant="secondary"
                className="mt-2 px-4 py-2"
                pending={reloading}
                onClick={(event) => {
                  // The button goes with a read that succeeds: the message keeps the focus.
                  event.currentTarget.closest<HTMLElement>('[tabindex="-1"]')?.focus();
                  reload();
                }}
              >
                {t("stop.reload")}
              </Button>
            )}
          </>
        )}
      </Alert>
    </div>
  );
}
