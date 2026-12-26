"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useFocusHandover } from "@/features/lead-shared/client";

import type { OlderRequirementChanges } from "./survey-panel-context";

/** The rows asked for stand above the panel: moving the focus must not scroll past them. */
const IN_PLACE: FocusOptions = { preventScroll: true };

type RequirementChangesPagingPanelProps = Pick<OlderRequirementChanges, "hasOlder" | "older"> & {
  /** The changes on the page and those of the lead. */
  shown: number;
  total: number;
  onOlder(): void;
};

/**
 * How many requirement changes the list above shows and the button for more (acquisition-owner-lead-queue IC-10). After
 * the last page the button is gone and its focus goes to the count.
 */
export function RequirementChangesPagingPanel({ shown, total, hasOlder, older, onOlder }: RequirementChangesPagingPanelProps) {
  const t = useTranslations("OwnerLeads");
  const count = useRef<HTMLParagraphElement>(null);
  const focus = useFocusHandover(hasOlder, count, IN_PLACE);
  const loading = older === "loading";
  const failed = typeof older === "object" ? older : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p
          ref={count}
          role="status"
          tabIndex={-1}
          className="rounded-sm text-sm text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
        >
          {shown < total
            ? t("survey.requirementChanges.newestShown", { shown, total })
            : t("survey.requirementChanges.allShown", { total })}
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
            {t(loading ? "survey.requirementChanges.olderLoading" : "survey.requirementChanges.older")}
          </Button>
        )}
      </div>
      {failed !== null && (
        <Alert tone="error">
          <p>{t("survey.requirementChanges.olderFailed")}</p>
          {failed.correlationId !== undefined && (
            <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: failed.correlationId })}</p>
          )}
        </Alert>
      )}
    </div>
  );
}
