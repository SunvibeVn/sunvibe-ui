"use client";

import { useTranslations } from "next-intl";
import { type Ref, useId } from "react";
import { Input } from "@/components/ui/input";
import { formatDateTime, formatLocalInput } from "@/lib/format/vietnam-time";

import type { CallBackField as CallBackFieldModel } from "../lib/call-back-state";

type CallBackFieldProps = {
  field: CallBackFieldModel;
  error?: string;
  disabled: boolean;
  /** Id of the form of the row: the field stands in another cell. */
  form: string;
  onChange(value: string): void;
  inputRef: Ref<HTMLInputElement>;
};

/**
 * "Call back" of the new History row (acquisition-owner-lead-queue-ui spec section 5): an optional date and time, read
 * as Vietnam time. Under it the chosen time as `dd/MM/yyyy HH:mm`, since the browser draws the input in its own
 * locale, then what Save does to the lead's call-back. That line can appear while nobody types (the time passes), so
 * it is read out.
 */
export function CallBackField({ field, error, disabled, form, onChange, inputRef }: CallBackFieldProps) {
  const t = useTranslations("OwnerLeads");
  const id = useId();
  const shownId = `${id}-shown`;
  const lineId = `${id}-line`;
  const errorId = `${id}-error`;
  const shown = formatLocalInput(field.value);
  return (
    <div className="mt-2">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-600">
        {t("history.callBack")}
      </label>
      <Input
        ref={inputRef}
        id={id}
        form={form}
        type="datetime-local"
        compact
        className="min-w-0"
        value={field.value}
        disabled={disabled}
        autoComplete="off"
        invalid={error !== undefined}
        aria-describedby={`${shownId} ${lineId} ${errorId}`}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={shownId} className="mt-1 text-xs text-slate-600 empty:hidden">
        {shown !== "" && t("survey.form.shownVietnam", { value: shown })}
      </p>
      <p id={lineId} aria-live="polite" className="text-xs text-amber-700 not-empty:mt-1">
        {field.ends !== null && t("history.callBackEnds", { time: formatDateTime(field.ends) })}
        {field.replaces !== null && t("history.callBackReplaces", { time: formatDateTime(field.replaces) })}
      </p>
      <p id={errorId} className="text-xs text-rose-600 not-empty:mt-1">
        {error}
      </p>
    </div>
  );
}
