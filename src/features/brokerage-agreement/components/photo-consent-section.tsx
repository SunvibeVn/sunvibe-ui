"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";

import type { PhotoConsentModel } from "../lib/photo-consent-model";
import { phraseText } from "../lib/version-terms-model";
import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import { PhotoConsentWithdrawalDialog } from "./photo-consent-withdrawal-dialog";

type PhotoConsentSectionProps = {
  agreementId: string;
  model: PhotoConsentModel;
  /** A 204 of the record: the page reads the agreement again. */
  onDone: () => void;
  /** A refused record (403 or a 409 other than a change at the same time): the page reads again and shows the code. */
  onChanged: (code: string) => void;
  /** "Reload" in the dialog: the page reads the agreement again. */
  onReload: () => void;
  /** After an outcome nobody knows: the page reads the agreement again in place, and answers whether it could (SV-523). */
  onUnknown: (sent: BrokerageAgreementPhotoConsentWithdrawalRequest) => Promise<boolean>;
};

/**
 * "Photo permission" on the staff page (brokerage-agreement US-7 AC-1, AC-4, BR-9, spec section 6): what the owner said,
 * outside the website, that 43space may no longer show, newest first, as text (private values, BR-17: never markup); then,
 * for a viewer who may record a withdrawal now (a hint, the server decides), what the button is for and the button, which
 * opens the dialog. The records stay after the agreement ended. The section makes no call of its own on mount: it is a part
 * of the detail and loads, fails and reloads with it.
 */
export function PhotoConsentSection({ agreementId, model, onDone, onChanged, onReload, onUnknown }: PhotoConsentSectionProps) {
  const t = useTranslations("BrokerageAgreement");
  const titleId = useId();
  const [open, setOpen] = useState(false);

  const { lines, more, mayRecord } = model;
  const close = () => setOpen(false);

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={titleId} className="text-base font-semibold text-slate-900">
        {t("photoConsent.heading")}
      </h2>
      {mayRecord && <p className="text-sm text-slate-600">{t("photoConsent.intro")}</p>}
      {lines.length === 0 ? (
        <p className="text-sm text-slate-900">{t("photoConsent.none")}</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {lines.map((line, index) => (
            <li key={index} className="space-y-0.5">
              <p className="break-words text-slate-900">{phraseText(t, line.phrase)}</p>
              {line.source !== null && (
                <p className="whitespace-pre-line break-words text-slate-700">{t("photoConsent.source", { source: line.source })}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && <p className="text-sm text-slate-600">{t("photoConsent.more")}</p>}
      {mayRecord && (
        <Button variant="secondary" className="px-4 py-2" onClick={() => setOpen(true)}>
          {t("photoConsent.open")}
        </Button>
      )}
      {open && mayRecord && (
        <PhotoConsentWithdrawalDialog
          agreementId={agreementId}
          onClose={close}
          onDone={() => {
            close();
            onDone();
          }}
          onChanged={(code) => {
            close();
            onChanged(code);
          }}
          onReload={() => {
            close();
            onReload();
          }}
          onUnknown={onUnknown}
        />
      )}
    </section>
  );
}
