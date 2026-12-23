"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ForbiddenNotice } from "@/features/auth/client";

import type { useFocusHandover } from "../lib/use-focus-handover";

type ReadFailureNoticeProps = {
  error: { kind: string; correlationId?: string };
  /** What any failure but a 403 says. */
  failedText: string;
  /** `run` settles when the read ended; the notice goes away when it worked. Left out: the page offers no retry. */
  retry?: {
    run(): Promise<unknown>;
    loadingText: string;
    /** Of `useFocusHandover`: the page's title takes the focus when the read worked and the button goes. */
    focus: ReturnType<typeof useFocusHandover>;
  };
};

/**
 * A page of a lead could not be read: the forbidden notice after a 403, `failedText` after anything else, the support
 * code and a retry. The forbidden notice takes the place of what was on the page, so it takes the focus when nothing has
 * it, as after the control that held it went with the page; the focus stays on a control that is still there.
 */
export function ReadFailureNotice({ error, failedText, retry }: ReadFailureNoticeProps) {
  const t = useTranslations("OwnerLeads");
  const notice = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);
  const [tries, setTries] = useState(0);
  const forbidden = error.kind === "forbidden";
  const supportCode = error.correlationId === undefined ? null : t("errors.supportCode", { correlationId: error.correlationId });

  useEffect(() => {
    if (!forbidden) return;
    if (document.activeElement === null || document.activeElement === document.body) notice.current?.focus();
  }, [forbidden, tries]);

  const again = async () => {
    if (retry === undefined || running) return;
    setRunning(true);
    await retry.run();
    setRunning(false);
    setTries((count) => count + 1);
  };

  return (
    <div className="space-y-4">
      {/* A new alert after every try, so that a second failure is read out too. */}
      <div key={tries} ref={notice} tabIndex={-1} className="space-y-4 focus:outline-none">
        {forbidden ? (
          <>
            <ForbiddenNotice />
            {supportCode !== null && <p className="text-xs text-slate-500">{supportCode}</p>}
          </>
        ) : (
          <Alert tone="error">
            <p>{failedText}</p>
            {supportCode !== null && <p className="mt-1 text-xs">{supportCode}</p>}
          </Alert>
        )}
      </div>
      {retry !== undefined && (
        // Not `disabled` while it runs: a disabled button loses the focus.
        <Button
          variant="secondary"
          className="aria-disabled:cursor-progress"
          aria-disabled={running || undefined}
          aria-busy={running || undefined}
          onClick={() => void again()}
          {...retry.focus}
        >
          {running ? retry.loadingText : t("errors.retry")}
        </Button>
      )}
    </div>
  );
}
