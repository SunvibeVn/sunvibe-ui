"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Alert } from "@/components/ui/alert";
import { formatDateTime } from "@/lib/format/vietnam-time";

import { leadRoute } from "../lib/intake-routes";
import { SCRIPT_VERSION } from "../lib/paper-check-form";
import { laterStop } from "../lib/paper-check-model";
import type { PaperCheckContext } from "../types";

/** The questions of BR-26 in the order of the call script; the answer that is sent names their version (PA-3, P7-D8). */
const QUESTIONS = ["name", "phone", "holder", "property", "consent", "sender"] as const;

type PaperCheckScriptSectionProps = {
  leadId: string;
  context: PaperCheckContext;
  /** After a stop: whether the landlord still wants the property advertised (BR-26 (e)). */
  asksAdvertising: boolean;
  /** A changed contact is checked, not evidence: the number to call is the one in use afterwards (BR-29). */
  recheck?: boolean;
};

/**
 * What to do before an acceptance: the paper, the call or the meeting, and what to ask (BR-26). The lead opens beside this
 * page, because leaving it forgets the evidence and what was typed.
 */
export function PaperCheckScriptSection({ leadId, context, asksAdvertising, recheck = false }: PaperCheckScriptSectionProps) {
  const t = useTranslations("InventoryIntake");
  const askId = useId();
  const later = laterStop(context);
  return (
    <div className="space-y-2 text-sm text-slate-700">
      <h3 className="font-semibold text-slate-900">{t(recheck ? "recheck.script.title" : "paperCheck.script.title")}</h3>
      {/* When, and not why: a stop is one of several reasons. */}
      {context.earliestContactAfter && (
        <Alert tone="info">{t("paperCheck.script.earliest", { time: formatDateTime(context.earliestContactAfter) })}</Alert>
      )}
      {context.landlordStoppedBefore === true && <p>{t("paperCheck.script.stoppedBefore")}</p>}
      {later !== null && <p>{t("paperCheck.script.laterStop", { time: formatDateTime(later) })}</p>}
      <p>{t(recheck ? "recheck.script.paper" : "paperCheck.script.paper")}</p>
      <p>{t(recheck ? "recheck.script.call" : "paperCheck.script.call")}</p>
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
        {recheck && <li>{t("recheck.script.change")}</li>}
        {QUESTIONS.map((question) => (
          <li key={question}>{t(`paperCheck.script.questions.${question}`)}</li>
        ))}
        {asksAdvertising && <li>{t("paperCheck.script.questions.advertising")}</li>}
      </ol>
      <p>{t("paperCheck.script.withdrawal")}</p>
      <p className="text-xs text-slate-500">{t("paperCheck.script.note", { version: SCRIPT_VERSION })}</p>
    </div>
  );
}
