"use client";

import { useTranslations } from "next-intl";
import { type ComponentProps, useId } from "react";

import { formatDateTime } from "@/lib/format/vietnam-time";

import { OLD_CONFIRMATIONS_VERSION } from "../lib/old-confirmations-form";
import { accountConfirmationsView } from "../lib/old-confirmations-model";

import { AccountConfirmationsForm } from "./account-confirmations-form";
import { AccountConfirmationsList } from "./account-confirmations-list";

const strong = "font-medium text-slate-900";

/**
 * Accounts that confirmed the lead before the paper was recorded can go on stopping the home; the landlord can end that with
 * one answer (paper owner PL-49). For an independent checker alone, and on most leads there is nothing to draw.
 */
export function AccountConfirmationsSection(form: ComponentProps<typeof AccountConfirmationsForm>) {
  const t = useTranslations("InventoryIntake");
  const askId = useId();
  const { context } = form;
  const view = accountConfirmationsView(context);
  if (view === null) return null;
  const { holds, lastTry, callAfter } = view;
  const answers = view.offered.length > 0;
  const asks = view.offered.includes("AGREED");

  return (
    <div className="space-y-4">
      <div className="space-y-2 text-sm text-slate-700">
        <h3 className="font-semibold text-slate-900">{t("accountConfirmations.title")}</h3>
        {view.canStop && <p className={strong}>{t("accountConfirmations.canStop")}</p>}
        {view.noYes && <p>{t("accountConfirmations.noYes")}</p>}
        {lastTry !== null && (
          <p className={strong}>
            {t(lastTry.afterTheCall ? "accountConfirmations.triedAfter" : "accountConfirmations.triedBefore", { time: formatDateTime(lastTry.at) })}
          </p>
        )}
        {lastTry?.afterTheCall === true && <p>{t("accountConfirmations.tryAgain")}</p>}
        <p className={strong}>{t("accountConfirmations.quiet")}</p>
        {answers && view.managerChecked && <p className={strong}>{t("accountConfirmations.managerChecked")}</p>}
        {answers && (
          <p className={strong}>
            {callAfter === null ? t("accountConfirmations.oneDay") : t("accountConfirmations.callAfter", { time: formatDateTime(callAfter) })}
          </p>
        )}
        {/* The call script asks for a yes only where one can be stored. */}
        {asks && (
          <>
            <p>{t("accountConfirmations.askWhen")}</p>
            <p id={askId} className={strong}>
              {t("accountConfirmations.ask")}
            </p>
            <ol aria-labelledby={askId} className="list-decimal space-y-1 pl-5">
              <li>{t("accountConfirmations.questions.before")}</li>
              <li>{t("accountConfirmations.questions.agree")}</li>
            </ol>
            <p className="text-xs text-slate-500">{t("paperCheck.script.note", { version: OLD_CONFIRMATIONS_VERSION })}</p>
          </>
        )}
        {(answers || holds) && <p>{t("accountConfirmations.thisLead")}</p>}
        {answers && (
          <>
            <p>{t("accountConfirmations.stopStays")}</p>
            <p>{t(context.accepted === true ? "accountConfirmations.otherPersonAccepted" : "accountConfirmations.otherPersonWaits")}</p>
          </>
        )}
        {view.questionsChanged && <p className={strong}>{t("accountConfirmations.questionsChanged")}</p>}
      </div>
      <AccountConfirmationsList answers={view.answers} total={view.total} />
      {holds && <p className="text-sm text-slate-700">{t("accountConfirmations.falsePaper")}</p>}
      {answers && <AccountConfirmationsForm {...form} />}
    </div>
  );
}
