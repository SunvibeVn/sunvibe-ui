"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";

import { initialListingReportState, type ListingReportFormState, type ReportField } from "../lib/form-state";
import { submitListingReport } from "../lib/listing-report-flow";
import { EMPTY_LISTING_REPORT, type ListingReportValues, readListingReportValues } from "../lib/listing-report-form";
import { listingReportSchema, REPORT_CATEGORIES } from "../schemas/listing-report.schema";

import { ListingReportNotice } from "./listing-report-notice";
import { useFieldErrors } from "./use-field-errors";

/** A native control's look in the shared palette, as owner intake's consent box. */
const CHOICE_CLASS =
  "mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

type ListingReportFormProps = {
  code: string;
  /** Called by the notice's close button, after a 202. */
  onDone: () => void;
};

/**
 * The report form inside the dialog (listing-detail E07-S2 spec 3.1 to 3.3; BR-11): six reasons, an optional description,
 * an optional contact with its consent; each problem under its field, an answer's sentence under the form, and the
 * notice in the form's place after a 202. The action reads the form's own data, so every check runs in it (forms.mdc).
 */
export function ListingReportForm({ code, onDone }: ListingReportFormProps) {
  const t = useTranslations("ListingDetail.report");
  const idOf = useId();
  const [values, setValues] = useState<ListingReportValues>(EMPTY_LISTING_REPORT);
  const messageRef = useRef<HTMLDivElement>(null);

  const [state, formAction] = useActionState(
    (_previous: ListingReportFormState, formData: FormData) => submitListingReport(code, readListingReportValues(formData)),
    initialListingReportState,
  );
  const fields = useFieldErrors(listingReportSchema, values, state.fieldErrors);

  // An answer's sentence takes the focus, so a screen reader hears it.
  useEffect(() => {
    if (state.messageKey !== undefined) messageRef.current?.focus();
  }, [state]);

  if (state.status === "success" && state.success !== undefined) {
    return (
      <ListingReportNotice
        category={state.success.category}
        companyChannelOrNull={state.success.companyChannelOrNull}
        onClose={onDone}
      />
    );
  }

  const set = (field: ReportField, patch: Partial<ListingReportValues>) => {
    fields.changed(field);
    setValues((current) => ({ ...current, ...patch }));
  };
  const errorText = (field: ReportField): string | undefined => {
    const key = fields.errorFor(field);
    return key === undefined ? undefined : t(key);
  };

  const categoryError = errorText("category");
  const categoryErrorId = `${idOf}-category-error`;
  const descriptionId = `${idOf}-description`;
  const descriptionError = errorText("description");
  const contactId = `${idOf}-contact`;
  const contactError = errorText("contact");
  const consentError = errorText("consent");
  const consentErrorId = `${idOf}-consent-error`;
  const hasContact = values.contact.trim() !== "";

  return (
    <form
      action={formAction}
      // Every field is controlled: the reset React makes after a form action would clear the fields on screen while the
      // state keeps them, so a refused report would look emptied. What was typed stays (spec 3.2, 3.3).
      onReset={(event) => event.preventDefault()}
      noValidate
      className="min-w-0 space-y-4"
    >
      <fieldset className="min-w-0 space-y-1.5" aria-describedby={categoryError === undefined ? undefined : categoryErrorId}>
        <legend className="text-small font-medium text-ink">{t("categoryLegend")}</legend>
        <div className="space-y-2 pt-1">
          {REPORT_CATEGORIES.map((category) => (
            <label key={category} className="flex items-start gap-2 text-small text-ink">
              <input
                type="radio"
                name="category"
                value={category}
                checked={values.category === category}
                onChange={() => set("category", { category })}
                className={CHOICE_CLASS}
              />
              <span>{t(`categories.${category}`)}</span>
            </label>
          ))}
        </div>
        {categoryError !== undefined && (
          <p id={categoryErrorId} className="text-small text-error">
            {categoryError}
          </p>
        )}
      </fieldset>

      <FormField id={descriptionId} label={t("descriptionLabel")} error={descriptionError} hint={t("descriptionHint")}>
        <Textarea
          id={descriptionId}
          name="description"
          rows={4}
          value={values.description}
          invalid={descriptionError !== undefined}
          aria-describedby={describedBy(descriptionId, descriptionError, true)}
          onChange={(event) => set("description", { description: event.target.value })}
          onBlur={() => fields.onBlur("description")}
        />
      </FormField>

      <FormField id={contactId} label={t("contactLabel")} error={contactError} hint={t("contactHint")}>
        <Input
          id={contactId}
          name="contact"
          type="text"
          autoComplete="off"
          value={values.contact}
          invalid={contactError !== undefined}
          aria-describedby={describedBy(contactId, contactError, true)}
          onChange={(event) => {
            const contact = event.target.value;
            // Without a contact there is nothing to consent to: the box goes, and its tick with it (BR-11).
            set("contact", contact.trim() === "" ? { contact, consent: false } : { contact });
          }}
          onBlur={() => fields.onBlur("contact")}
        />
      </FormField>

      {hasContact && (
        <div className="space-y-1.5">
          <label className="flex items-start gap-2 text-small text-ink">
            <input
              type="checkbox"
              name="consent"
              checked={values.consent}
              aria-invalid={consentError !== undefined || undefined}
              aria-describedby={consentError === undefined ? undefined : consentErrorId}
              onChange={(event) => set("consent", { consent: event.target.checked })}
              className={CHOICE_CLASS}
            />
            <span>{t("consent")}</span>
          </label>
          {consentError !== undefined && (
            <p id={consentErrorId} className="text-small text-error">
              {consentError}
            </p>
          )}
        </div>
      )}

      <div className="flex justify-end">
        <SubmitButton fullWidth={false}>{t("submit")}</SubmitButton>
      </div>

      {state.messageKey !== undefined && (
        <div ref={messageRef} tabIndex={-1} className="focus:outline-none">
          <Alert tone="error">
            <p>{t(state.messageKey)}</p>
          </Alert>
        </div>
      )}
    </form>
  );
}
