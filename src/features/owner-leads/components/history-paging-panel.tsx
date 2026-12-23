"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useFocusHandover } from "@/features/lead-shared/client";

import type { LeadUiError } from "../lib/lead-ui-error";


type HistoryPagingPanelProps = {
  /** The entries on the page and those of the lead, as far as the page knows. */
  shown: number;
  total: number;
  hasOlder: boolean;
  /** The first entry of the lead is on the page. */
  complete: boolean;
  older: "idle" | "loading" | LeadUiError;
  onOlder(): void;
};

/**
 * How much of the History the table shows and the button for more (SV-055). It stands above the table, where the older
 * entries appear. After the last page the button is gone and its focus goes to the count.
 */
export function HistoryPagingPanel({ shown, total, hasOlder, complete, older, onOlder }: HistoryPagingPanelProps) {
  const t = useTranslations("OwnerLeads");
  const count = useRef<HTMLParagraphElement>(null);
  const focus = useFocusHandover(hasOlder, count);
  const loading = older === "loading";
  const failed = typeof older === "object" ? older : null;

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p
          ref={count}
          role="status"
          tabIndex={-1}
          className="rounded-sm text-sm text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
        >
          {complete ? t("history.allShown", { total }) : t("history.newestShown", { shown, total })}
        </p>
        {hasOlder && (
          // Not `disabled` while it loads: a disabled button loses the focus. The page asks once for a double click.
          <Button
            variant="secondary"
            className="px-4! py-2! aria-disabled:cursor-progress"
            aria-disabled={loading || undefined}
            aria-busy={loading || undefined}
            {...focus}
            onClick={onOlder}
          >
            {loading ? t("history.olderLoading") : t("history.older")}
          </Button>
        )}
      </div>
      {failed !== null && (
        <Alert tone="error">
          <p>{t("history.olderFailed")}</p>
          {failed.correlationId !== undefined && (
            <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: failed.correlationId })}</p>
          )}
        </Alert>
      )}
    </div>
  );
}
