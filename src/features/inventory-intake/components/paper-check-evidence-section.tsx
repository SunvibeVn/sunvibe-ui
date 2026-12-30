"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/lib/format/vietnam-time";

import { signalRows } from "../lib/paper-check-model";
import { DOCUMENT_TYPE_LABEL } from "../lib/paper-owner-text";
import type { PaperCheckContext } from "../types";

import { LandlordWithdrawalsList } from "./landlord-withdrawals-list";
import { Fact } from "./step-card";

/** The evidence beside the landlord's record, the signals and the earlier refusals: for a checker, on no Sale's screen. */
export function PaperCheckEvidenceSection({ context }: { context: PaperCheckContext }) {
  const t = useTranslations("InventoryIntake");
  const refusalsId = useId();
  const { documentType, documentDate, fileReference, recordedAt, pendingName, pendingPhone } = context;
  // Null about the evidence is no "none" for whoever may check the contact alone (PL-45): only the record is shown then.
  const alone = context.recheckOnly === true;
  const refusals = context.refusals ?? [];
  const signals = signalRows(context);
  const compared = [
    { key: "name", typed: context.typedName, stored: context.storedName, differs: context.nameDiffers },
    { key: "phone", typed: context.typedPhone, stored: context.storedPhone, differs: context.phoneDiffers },
  ] as const;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">{t("paperCheck.evidence.title")}</h3>
        <dl className="grid gap-3 sm:grid-cols-4">
          {documentType && <Fact label={t("paperCheck.evidence.document")}>{t(DOCUMENT_TYPE_LABEL[documentType])}</Fact>}
          {documentDate && <Fact label={t("paperCheck.evidence.documentDate")}>{formatDate(documentDate)}</Fact>}
          {fileReference && <Fact label={t("paperCheck.evidence.fileReference")}>{fileReference}</Fact>}
          {recordedAt && <Fact label={t("paperCheck.evidence.recordedAt")}>{formatDateTime(recordedAt)}</Fact>}
        </dl>
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <td className="w-1/4 py-1 pr-2" />
              {!alone && (
                <th scope="col" className="py-1 pr-2 align-bottom font-medium">
                  {t("paperCheck.evidence.typed")}
                </th>
              )}
              <th scope="col" className="py-1 align-bottom font-medium">
                {t("paperCheck.evidence.stored")}
              </th>
            </tr>
          </thead>
          <tbody>
            {compared.map(({ key, typed, stored, differs }) => (
              <tr key={key} className="border-b border-slate-100 align-top text-slate-900">
                <th scope="row" className="py-1.5 pr-2 font-normal text-slate-600">
                  {t(`paperCheck.evidence.${key}`)}
                  {differs === true && (
                    <span className="mt-1 block">
                      <Badge tone="warning" wrap>
                        {t("paperCheck.evidence.differs")}
                      </Badge>
                    </span>
                  )}
                </th>
                {!alone && <td className="py-1.5 pr-2 break-words">{typed ?? t("paperCheck.evidence.none")}</td>}
                <td className="py-1.5 break-words">{stored ?? t("paperCheck.evidence.none")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(pendingName || pendingPhone) && (
          <dl>
            <Fact label={t("paperCheck.evidence.pending")}>{[pendingName, pendingPhone].filter(Boolean).join(", ")}</Fact>
          </dl>
        )}
      </div>
      {signals.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{t("paperCheck.signalsTitle")}</h3>
          <dl className="mt-1 space-y-1 text-sm">
            {signals.map((row) => (
              <div key={row.key} className="flex justify-between gap-4">
                <dt className="text-slate-600">{t(row.key)}</dt>
                <dd className="font-medium text-slate-900">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {refusals.length > 0 && (
        <div>
          <h3 id={refusalsId} className="text-sm font-semibold text-slate-900">
            {t("paperCheck.refusalsTitle")}
          </h3>
          <ul aria-labelledby={refusalsId} className="mt-1 space-y-2 text-sm text-slate-700">
            {refusals.map((row, index) => (
              <li key={`${row.checkedAt}-${index}`} className="break-words">
                <span className="font-medium text-slate-900">
                  {t(row.reason ? `paperCheck.refuse.reasons.${row.reason}` : "paperCheck.accountRefusal")}
                </span>
                {row.checkedAt && <span className="text-xs text-slate-500"> ({formatDateTime(row.checkedAt)})</span>}
                {row.leadSentBy && (
                  <span className="block text-slate-600">
                    {t("paperCheck.accept.leadSentBy")}: {t(`paperCheck.accept.${row.leadSentBy}`)}
                  </span>
                )}
                {row.basis && <span className="block">{row.basis}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {context.accountWithdrawnAt && (
        <p className="text-sm text-slate-700">{t("paperCheck.evidence.accountWithdrew", { time: formatDateTime(context.accountWithdrawnAt) })}</p>
      )}
      {context.withdrawals && <LandlordWithdrawalsList recorded={context.withdrawals} />}
    </div>
  );
}
