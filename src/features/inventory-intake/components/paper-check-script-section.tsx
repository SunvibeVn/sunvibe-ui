"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { leadRoute } from "../lib/intake-routes";
import { SCRIPT_VERSION } from "../lib/paper-check-form";

/** The questions of BR-26 in the order of the call script; the answer that is sent names their version (PA-3, P7-D8). */
const QUESTIONS = ["name", "phone", "holder", "property", "consent", "sender"] as const;

/**
 * What to do before an acceptance: the paper, the call or the meeting, and what to ask (BR-26). The lead opens beside this
 * page, because leaving it forgets the evidence and what was typed.
 */
export function PaperCheckScriptSection({ leadId }: { leadId: string }) {
  const t = useTranslations("InventoryIntake");
  const askId = useId();
  return (
    <div className="space-y-2 text-sm text-slate-700">
      <h3 className="font-semibold text-slate-900">{t("paperCheck.script.title")}</h3>
      <p>{t("paperCheck.script.paper")}</p>
      <p>{t("paperCheck.script.call")}</p>
      <Link
        href={leadRoute(leadId)}
        prefetch={false}
        target="_blank"
        rel="noopener"
        className="inline-flex font-semibold text-violet-700 hover:text-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
      >
        {t("paperCheck.script.leadLink")}
      </Link>
      <p>{t("paperCheck.script.meeting")}</p>
      <p id={askId} className="font-medium text-slate-900">
        {t("paperCheck.script.ask")}
      </p>
      <ol aria-labelledby={askId} className="list-decimal space-y-1 pl-5">
        {QUESTIONS.map((question) => (
          <li key={question}>{t(`paperCheck.script.questions.${question}`)}</li>
        ))}
      </ol>
      <p>{t("paperCheck.script.withdrawal")}</p>
      <p className="text-xs text-slate-500">{t("paperCheck.script.note", { version: SCRIPT_VERSION })}</p>
    </div>
  );
}
