import { useTranslations } from "next-intl";
import { useId } from "react";

import type { PaperRecordLines } from "../lib/paper-record-model";

/**
 * The read-only document of a SIGNED record (brokerage-agreement E05-S11, spec section 6, S11-D12): its type, number,
 * signing date, the owner's signatory, and Sunvibe's signatory with the title, as written on the document. A value the
 * answer leaves out has no line. Private values (BR-17), shown only on the staff page, as text: the panel holds no field
 * and no action. A NOT_SIGNED record has no panel; its time and reason are the version's answer lines.
 */
export function PaperRecordPanel({ lines }: { lines: PaperRecordLines }) {
  const t = useTranslations("BrokerageAgreement");
  const titleId = useId();
  const item = (label: string, value: string) => (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-words text-slate-900">{value}</dd>
    </div>
  );
  const { documentTypeKey, number, signedOnText, ownerSignatoryName, sunvibeSignatory } = lines;

  return (
    <div role="group" aria-labelledby={titleId} className="space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <p id={titleId} className="font-medium text-slate-900">
        {t("paperRecord.document")}
      </p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        {documentTypeKey !== null && item(t("paperRecord.panel.documentType"), t(documentTypeKey))}
        {number !== null && item(t("paperRecord.panel.number"), number)}
        {signedOnText !== null && item(t("paperRecord.panel.signedOn"), signedOnText)}
        {ownerSignatoryName !== null && item(t("paperRecord.panel.ownerSignatory"), ownerSignatoryName)}
        {sunvibeSignatory !== null &&
          item(
            t("paperRecord.panel.sunvibeSignatory"),
            sunvibeSignatory.title === null
              ? sunvibeSignatory.name
              : t("paperRecord.panel.sunvibeSignatoryValue", { name: sunvibeSignatory.name, title: sunvibeSignatory.title }),
          )}
      </dl>
    </div>
  );
}
