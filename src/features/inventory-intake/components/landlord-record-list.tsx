"use client";

import { useTranslations } from "next-intl";

import { formatDate, formatDateTime } from "@/lib/format/vietnam-time";

import { DOCUMENT_TYPE_LABEL } from "../lib/paper-owner-text";
import type { IntakeLandlord } from "../types";

import { Fact } from "./step-card";

/** What a look at the landlord answered: the paper, and for managers the record with what waits for a check. */
export function LandlordRecordList({ landlord }: { landlord: IntakeLandlord }) {
  const t = useTranslations("InventoryIntake");
  const { fullName, phone, documentType, documentDate, fileReference, managed } = landlord;
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {fullName && <Fact label={t("landlord.record.name")}>{fullName}</Fact>}
      {phone && <Fact label={t("landlord.record.phone")}>{phone}</Fact>}
      {documentType && <Fact label={t("landlord.record.document")}>{t(DOCUMENT_TYPE_LABEL[documentType])}</Fact>}
      {documentDate && <Fact label={t("landlord.record.documentDate")}>{formatDate(documentDate)}</Fact>}
      {fileReference && <Fact label={t("landlord.record.fileReference")}>{fileReference}</Fact>}
      {managed?.recordState && <Fact label={t("landlord.record.recordState")}>{t(`landlord.record.${managed.recordState}`)}</Fact>}
      {managed?.recheckSince && <Fact label={t("landlord.record.recheckSince")}>{formatDateTime(managed.recheckSince)}</Fact>}
      {managed?.pendingName && <Fact label={t("landlord.record.pendingName")}>{managed.pendingName}</Fact>}
      {managed?.pendingPhone && <Fact label={t("landlord.record.pendingPhone")}>{managed.pendingPhone}</Fact>}
    </dl>
  );
}
