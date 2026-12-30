"use client";

import { useTranslations } from "next-intl";
import { type ComponentProps, useId } from "react";

import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format/vietnam-time";

import { recheckContext, recheckOffer } from "../lib/landlord-recheck-form";
import { recheckView } from "../lib/paper-check-model";
import { DOCUMENT_TYPE_LABEL } from "../lib/paper-owner-text";

import { useIntake } from "./intake-context";
import { LandlordRecheckForm } from "./landlord-recheck-form";
import { PaperCheckScriptSection } from "./paper-check-script-section";

type LandlordRecheckSectionProps = ComponentProps<typeof LandlordRecheckForm> & {
  disabled: boolean;
  /** Reads the accepted evidence of the same landlord in place of the one on screen; the server logs each look. */
  onRead(proofId: string): void;
};

/**
 * A changed contact waits for a second person (BR-29, 4.6). The check names evidence of this lead that was accepted for the
 * landlord, so beside other evidence stands where it is made, before anybody calls.
 */
export function LandlordRecheckSection({ disabled, onRead, ...form }: LandlordRecheckSectionProps) {
  const t = useTranslations("InventoryIntake");
  const { leadId } = useIntake();
  const papersId = useId();
  const { context, values } = form;
  const view = recheckView(context);
  if (view.kind === "none") return null;
  if (view.kind !== "form") {
    return (
      <div className="space-y-2 text-sm text-slate-700">
        <p>{t(`recheck.${view.kind}`)}</p>
        {view.kind === "acceptedOne" && (
          <Button variant="secondary" disabled={disabled} onClick={() => onRead(view.proofId)}>
            {t("recheck.readAccepted")}
          </Button>
        )}
      </div>
    );
  }
  const papers = context.recheck?.evidences?.newest ?? [];
  const total = context.recheck?.evidences?.total ?? 0;
  const callHelps = values.outcome !== "STAFF_SENT_LEAD" && recheckOffer(context).outcomes.length > 1;
  return (
    <div className="space-y-4">
      {papers.length > 0 && (
        <div className="text-sm text-slate-700">
          <h3 id={papersId} className="font-semibold text-slate-900">
            {t("recheck.papers")}
          </h3>
          <ul aria-labelledby={papersId} className="mt-1 space-y-1">
            {papers.map(({ documentType, documentDate, fileReference }, index) => (
              <li key={`${fileReference}-${index}`} className="break-words">
                {[documentType && t(DOCUMENT_TYPE_LABEL[documentType]), documentDate && formatDate(documentDate), fileReference].filter(Boolean).join(", ")}
              </li>
            ))}
          </ul>
          {total > papers.length && <p>{t("withdrawal.recorded.newest", { shown: papers.length, count: total })}</p>}
        </div>
      )}
      {callHelps && <PaperCheckScriptSection leadId={leadId} context={recheckContext(context, values.outcome)} asksAdvertising={false} recheck />}
      <LandlordRecheckForm {...form} />
    </div>
  );
}
