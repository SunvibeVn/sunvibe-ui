"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";

import { Alert } from "@/components/ui/alert";

import type { ListingKey } from "../lib/revision-text";

/**
 * The sentences of a refused photo upload or removal (listing-publish E06-S11, spec section 6), one line each. `ref` is
 * the box its owner moves the focus to.
 */
export function PhotoAnswerNotice({ messageKeys, ref }: { messageKeys: readonly ListingKey[]; ref: Ref<HTMLDivElement> }) {
  const t = useTranslations("ListingPublish");
  return (
    <div ref={ref} tabIndex={-1} className="focus:outline-none">
      <Alert tone="error">
        {messageKeys.map((key) => (
          <p key={key}>{t(key)}</p>
        ))}
      </Alert>
    </div>
  );
}
