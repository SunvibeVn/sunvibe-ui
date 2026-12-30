"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { todayInVietnam } from "@/lib/format/vietnam-time";

import type { PaperValues } from "../lib/landlord-evidence-form";
import { DOCUMENT_TYPE_LABEL } from "../lib/paper-owner-text";
import type { PaperDocumentType } from "../types";

const DOCUMENT_TYPES = Object.keys(DOCUMENT_TYPE_LABEL) as PaperDocumentType[];
const REFERENCE_BOX_MAX = 30;

type DocumentField = Exclude<keyof PaperValues, "fullName">;
type SharedProps = Pick<ComponentProps<"input">, "autoComplete" | "aria-required" | "aria-describedby"> & {
  id: string;
  value: string;
  invalid: boolean;
  onChange(event: { target: { value: string } }): void;
};

type LandlordDocumentSectionProps = {
  /** What every control of the form has: its id, its value and how it changes. */
  common(field: DocumentField, hasHint: boolean): SharedProps;
  errorOf(field: DocumentField): string | undefined;
};

/** Kind, date and file reference of the landlord's paper, as evidence is recorded and as it is corrected. */
export function LandlordDocumentSection({ common, errorOf }: LandlordDocumentSectionProps) {
  const t = useTranslations("InventoryIntake");
  const type = common("documentType", true);
  const date = common("documentDate", false);
  const reference = common("fileReference", true);
  return (
    <>
      <FormField id={type.id} label={t("landlord.form.documentType")} required error={errorOf("documentType")} hint={t("landlord.form.documentTypeHint")}>
        <Select compact {...type}>
          <option value="">{t("landlord.form.documentTypePlaceholder")}</option>
          {DOCUMENT_TYPES.map((value) => (
            <option key={value} value={value}>
              {t(DOCUMENT_TYPE_LABEL[value])}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={date.id} label={t("landlord.form.documentDate")} required error={errorOf("documentDate")}>
        <Input compact type="date" max={todayInVietnam()} {...date} />
      </FormField>
      <FormField id={reference.id} label={t("landlord.form.fileReference")} required error={errorOf("fileReference")} hint={t("landlord.form.fileReferenceHint")}>
        <Input compact type="text" autoCapitalize="characters" spellCheck={false} maxLength={REFERENCE_BOX_MAX} {...reference} />
      </FormField>
    </>
  );
}
