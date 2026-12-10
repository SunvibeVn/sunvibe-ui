"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** The two categories whose notice warns against paying anyone first (BR-11). */
const MONEY_CATEGORIES: readonly string[] = ["SUSPECTED_SCAM", "MONEY_REQUESTED"];

type ListingReportNoticeProps = {
  category: string;
  /** The company's channel the server names; `null` when it names none (E-15). */
  companyChannelOrNull: string | null;
  onClose: () => void;
};

/**
 * What replaces the report form after a 202 (listing-detail E07-S2 spec 3.3; RP-4): the same sentence for every 202, so
 * a stored, dropped or absorbed report reads alike; the money reminder and the company's channel for scam and money
 * reports only. An info Alert, never a success colour or icon (design-system.mdc).
 */
export function ListingReportNotice({ category, companyChannelOrNull, onClose }: ListingReportNoticeProps) {
  const t = useTranslations("ListingDetail.report");
  const ref = useRef<HTMLDivElement>(null);
  const money = MONEY_CATEGORIES.includes(category);

  // The notice takes the focus from the gone submit button, so a screen reader reads it.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <div ref={ref} tabIndex={-1} className="space-y-4 focus:outline-none">
      <Alert tone="info">
        <div className="space-y-2">
          <p>{t("notice.received")}</p>
          {money && <p>{t("notice.noTransfer")}</p>}
          {money && companyChannelOrNull !== null && <p>{t("notice.channel", { channel: companyChannelOrNull })}</p>}
        </div>
      </Alert>
      <div className="flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          {t("notice.close")}
        </Button>
      </div>
    </div>
  );
}
