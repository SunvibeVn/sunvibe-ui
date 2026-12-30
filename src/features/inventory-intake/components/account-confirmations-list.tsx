"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { formatDateTime } from "@/lib/format/vietnam-time";

import type { IntakeKey } from "../lib/labels";
import type { AccountConfirmationAnswer } from "../types";

/** What an answer says now: a yes that ended reads as over, a no and a doubt never held anything. */
function stateOf({ answer, holds }: AccountConfirmationAnswer): IntakeKey {
  if (answer === "NOT_AGREED" || answer === "IN_DOUBT") return `accountConfirmations.said.${answer}`;
  return holds === true ? "accountConfirmations.said.AGREED" : "accountConfirmations.said.over";
}

/** The earlier answers of the landlord, the latest first, with the facts of each as far as it has them (PL-49, 7.2). */
export function AccountConfirmationsList({ answers, total }: { answers: readonly AccountConfirmationAnswer[]; total: number }) {
  const t = useTranslations("InventoryIntake");
  const titleId = useId();
  if (answers.length === 0) return null;
  return (
    <div className="text-sm text-slate-700">
      <h4 id={titleId} className="font-semibold text-slate-900">
        {t("accountConfirmations.answers")}
      </h4>
      <ul aria-labelledby={titleId} className="mt-1 space-y-2">
        {answers.map((entry, index) => {
          const { recordedAt, recordedBy, confirmedBy, method, contactedAt, numbersUsed = [], leadSentBy, basis } = entry;
          const spoke = [method && t(`paperCheck.accept.${method}`), contactedAt && formatDateTime(contactedAt)].filter(Boolean).join(", ");
          const numbers = numbersUsed.map((name) => t(`accountConfirmations.numbers.${name}`)).join(", ");
          return (
            // Two entries can be equal in every part; the list only ever changes as a whole.
            <li key={index} className="break-words">
              <span className="block font-medium text-slate-900">{t(stateOf(entry))}</span>
              {recordedAt && (
                <span className="block">
                  {recordedBy
                    ? t("withdrawal.recorded.by", { time: formatDateTime(recordedAt), staff: recordedBy })
                    : t("withdrawal.recorded.at", { time: formatDateTime(recordedAt) })}
                </span>
              )}
              {spoke !== "" && <span className="block">{numbers === "" ? spoke : `${spoke}: ${numbers}`}</span>}
              {leadSentBy && (
                <span className="block">
                  {t("paperCheck.accept.leadSentBy")}: {t(`paperCheck.accept.${leadSentBy}`)}
                </span>
              )}
              {confirmedBy && (
                <span className="block">
                  {t("accountConfirmations.confirmedBy")}: {t(`accountConfirmations.${confirmedBy}`)}
                </span>
              )}
              {basis && <span className="block">{basis}</span>}
            </li>
          );
        })}
      </ul>
      {total > answers.length && <p className="mt-1">{t("withdrawal.recorded.newest", { shown: answers.length, count: total })}</p>}
    </div>
  );
}
