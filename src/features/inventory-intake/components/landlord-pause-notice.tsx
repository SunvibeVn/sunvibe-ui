"use client";

import { useTranslations } from "next-intl";

import { deadEndOf } from "../lib/landlord-contact-form";
import type { LandlordCheckLeft } from "../types";

type LandlordPauseNoticeProps = {
  homes: number;
  left: LandlordCheckLeft;
  confirmed: boolean;
  onConfirm(confirmed: boolean): void;
  disabled: boolean;
};

/**
 * What a command on the contact stops, and whether somebody can still check it afterwards (4.6, E-29). A dead end is no
 * refusal, because a meeting is a way out; it needs a tick.
 */
export function LandlordPauseNotice({ homes, left, confirmed, onConfirm, disabled }: LandlordPauseNoticeProps) {
  const t = useTranslations("InventoryIntake");
  const deadEnd = deadEndOf(left);
  return (
    <div className="max-w-xl space-y-1 text-sm text-slate-700">
      <p className="font-medium text-slate-900">{t("contact.pause.homes", { count: homes })}</p>
      <p>{t("contact.pause.checkers", { count: left.checkersLeft ?? 0 })}</p>
      <p>{t("contact.pause.numbers", { count: left.leadNumbersLeft ?? 0 })}</p>
      {deadEnd !== null && (
        <label className="flex items-start gap-2 text-slate-800">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
            checked={confirmed}
            disabled={disabled}
            onChange={(event) => onConfirm(event.target.checked)}
          />
          <span className="min-w-0 break-words">{t(`contact.pause.confirm.${deadEnd}`)}</span>
        </label>
      )}
    </div>
  );
}
