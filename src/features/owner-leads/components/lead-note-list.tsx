"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

import type { LeadRow } from "./lead-row";

/**
 * NOTE of one lead, in the table and in the card: the call-back first, then "Potential Duplicate"; a dash with neither
 * (acquisition-owner-lead-queue-ui spec section 5). An overdue call-back says so in words, not by its colour alone.
 */
export function LeadNoteList({ callBack, possibleDuplicate }: Pick<LeadRow, "callBack" | "possibleDuplicate">) {
  const t = useTranslations("OwnerLeads");
  return (
    <div className="flex flex-col items-start gap-1">
      {callBack !== null && (
        <Badge tone={callBack.overdue ? "warning" : "neutral"} wrap>
          {t(callBack.overdue ? "list.callBackOverdue" : "list.callBack", { time: callBack.time })}
        </Badge>
      )}
      {possibleDuplicate && <Badge tone="warning">{t("list.possibleDuplicate")}</Badge>}
      {callBack === null && !possibleDuplicate && <span className="text-slate-500">{t("list.noNote")}</span>}
    </div>
  );
}
