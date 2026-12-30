"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";

import type { PaperRecordPart } from "../lib/paper-record-model";

import { NotSignedDialog } from "./not-signed-dialog";
import { PaperRecordDialog } from "./paper-record-dialog";

type PaperRecordSectionProps = {
  /** The latest version locked for signing with the recording statement the detail answers; null without one. */
  part: PaperRecordPart | null;
  /** Whether the viewer is the lead's assigned Sale, who records (a hint, the server decides). */
  viewerIsAssignedSale: boolean;
  /** A 204 of either record: the page reads the agreement again. */
  onRecorded: () => void;
  /** "Reload" after a change made meanwhile: the page reads the agreement again. */
  onReload: () => void;
  /** After an outcome nobody knows: the page reads the agreement again in place, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
};

/** An instant on the staff page, as the version list formats its times (the page's provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/**
 * "Signed agreement" on the staff page (brokerage-agreement US-2 AC-1, AC-3, BR-16, S11-D3 to S11-D5, UF-1): while the
 * latest version is locked for signing and the detail answers the recording statement, the lead's assigned Sale reads
 * until when the signed agreement may be recorded and either records it ("Record the signed agreement") or records that
 * the owner did not sign. Any other reader sees nothing of it. Each button opens its dialog; a record reads the page again.
 */
export function PaperRecordSection({ part, viewerIsAssignedSale, onRecorded, onReload, onUnknown }: PaperRecordSectionProps) {
  const t = useTranslations("BrokerageAgreement");
  const format = useFormatter();
  const titleId = useId();
  const [open, setOpen] = useState<"record" | "notSigned" | null>(null);

  if (part === null || !viewerIsAssignedSale) return null;
  const close = () => setOpen(null);

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={titleId} className="text-base font-semibold text-slate-900">
        {t("paperRecord.title")}
      </h2>
      {part.answerBy !== null && (
        <p className="text-sm text-slate-700">
          {t("paperRecord.deadline", { time: format.dateTime(new Date(part.answerBy), TIME_FORMAT) })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button className="px-4 py-2" onClick={() => setOpen("record")}>
          {t("paperRecord.open")}
        </Button>
        <Button variant="secondary" className="px-4 py-2" onClick={() => setOpen("notSigned")}>
          {t("notSigned.open")}
        </Button>
      </div>
      {open === "record" && (
        <PaperRecordDialog part={part} onClose={close} onRecorded={onRecorded} onReload={onReload} onUnknown={onUnknown} />
      )}
      {open === "notSigned" && (
        <NotSignedDialog
          agreementId={part.agreementId}
          versionNo={part.versionNo}
          dataVersion={part.dataVersion}
          onClose={close}
          onRecorded={onRecorded}
          onReload={onReload}
          onUnknown={onUnknown}
        />
      )}
    </section>
  );
}
