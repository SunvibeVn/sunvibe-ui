"use client";

import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { PhotoRetry } from "../lib/photo-model";
import type { ListingKey } from "../lib/revision-text";

type PhotoReadNoticeProps = {
  /** What failed: the first read of the list, or a later one. */
  messageKey: ListingKey;
  retry: PhotoRetry;
  onRetry: () => void;
};

/**
 * A photo list that could not be read, with "Try again" (listing-publish E06-S13, E06S13-P20, SV-393 item 7). It stays
 * while the list is read again: the button keeps its text and the focus and drops a second press, and a status line of
 * its own says that the read runs or failed once more. When the notice goes, the focus it holds goes to the heading of
 * its section, which must take one.
 */
export function PhotoReadNotice({ messageKey, retry, onRetry }: PhotoReadNoticeProps) {
  const t = useTranslations("ListingPublish");
  const boxRef = useRef<HTMLDivElement>(null);
  const running = retry === "running";

  useLayoutEffect(() => {
    const box = boxRef.current;
    const headingId = box?.closest("section")?.getAttribute("aria-labelledby");
    return () => {
      if (headingId && box?.contains(document.activeElement)) document.getElementById(headingId)?.focus();
    };
  }, []);

  return (
    <div ref={boxRef} className="space-y-2">
      <Alert tone="error">
        <p>{t(messageKey)}</p>
      </Alert>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* `aria-disabled`, not `disabled` or `pending`: both take the focus away. */}
        <Button
          variant="secondary"
          className="px-4 py-2 aria-disabled:cursor-progress"
          aria-disabled={running || undefined}
          onClick={() => {
            if (!running) onRetry();
          }}
        >
          {t("photos.retry")}
        </Button>
        <p role="status" className="text-sm text-slate-700">
          {running && t("photos.retrying")}
          {retry === "failedAgain" && t("photos.failedAgain")}
        </p>
      </div>
    </div>
  );
}
