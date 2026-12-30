"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { formatDate, formatDateTime } from "@/lib/format/vietnam-time";

import type { LandlordStopEntries } from "../types";

const SHOWN = 5;

type LandlordWithdrawalsListProps = {
  recorded: LandlordStopEntries;
  /** The stops of everything, on whatever lead, in place of the withdrawals of this lead's property. */
  everything?: boolean;
};

/** Withdrawals that staff recorded: what was said, how, and by whom. */
export function LandlordWithdrawalsList({ recorded, everything = false }: LandlordWithdrawalsListProps) {
  const t = useTranslations("InventoryIntake");
  const titleId = useId();
  const newest = recorded.newest.slice(0, SHOWN);
  if (newest.length === 0) return null;
  return (
    <div className="space-y-1 text-sm text-slate-700">
      <p id={titleId} className="font-medium text-slate-900">
        {t(everything ? "contact.stops" : "withdrawal.recorded.title")}
      </p>
      <ul aria-labelledby={titleId} className="space-y-1">
        {newest.map((entry, index) => (
          // Two entries can be equal in every part; the list only ever changes as a whole.
          <li key={index} className="break-words">
            {[
              t(`withdrawal.recorded.told.${entry.informant}`, { day: formatDate(entry.toldOn) }),
              `${t(`withdrawal.channel.${entry.channel}`)}.`,
              entry.recordedByName
                ? t("withdrawal.recorded.by", { time: formatDateTime(entry.recordedAt), staff: entry.recordedByName })
                : t("withdrawal.recorded.at", { time: formatDateTime(entry.recordedAt) }),
            ].join(" ")}
          </li>
        ))}
      </ul>
      {recorded.total > newest.length && <p>{t("withdrawal.recorded.newest", { shown: newest.length, count: recorded.total })}</p>}
      {!everything && <p className="text-xs text-slate-500">{t("withdrawal.recorded.notEverything")}</p>}
    </div>
  );
}
