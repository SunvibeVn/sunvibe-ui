"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { UnsureAnswer } from "@/features/lead-shared/client";

import type { ListingKey } from "../lib/revision-text";

type UnsureNoticeProps = {
  answer: UnsureAnswer;
  /** Said beside an outcome nobody knows once the page was read: the listing changed since the command was sent. */
  changedKey?: ListingKey | null;
  /** The message, to take the focus after an answer. */
  ref?: Ref<HTMLDivElement>;
};

/**
 * What a form of the listing page says when its answer does not tell what became of the command (SV-523): the server was
 * busy and stored nothing, or nobody can tell whether the change was saved, with "Reload" while the page could not be
 * read again since, said again after each read that fails. Nothing for any other answer.
 */
export function UnsureNotice({ answer, changedKey = null, ref }: UnsureNoticeProps) {
  const t = useTranslations("ListingPublish");
  const { outcome, reload, reloading, failures } = answer;
  if (outcome === null) return null;
  const unread = outcome.kind === "unknown" && !outcome.read;

  return (
    <div ref={ref} tabIndex={-1} className="focus:outline-none">
      {/* A new alert after a "Reload" that failed: an unchanged one would not be read out again. */}
      <Alert key={failures} tone="error">
        {outcome.kind === "busy" ? <p>{t("unsure.busy")}</p> : <p>{t(unread ? "unsure.unread" : "unsure.unknown")}</p>}
        {outcome.kind === "unknown" && !unread && changedKey !== null && <p className="mt-1">{t(changedKey)}</p>}
        {unread && (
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
            {t("unsure.reload")}
          </Button>
        )}
      </Alert>
    </div>
  );
}
