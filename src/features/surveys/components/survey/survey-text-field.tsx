"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatLocalInput } from "@/lib/format/vietnam-time";

import { sameUnit } from "../../lib/checklist/unit-equality";

type SurveyTextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  optional?: boolean;
  /** A textarea of this many rows; an input when left out. */
  rows?: number;
  /** `datetime-local` or `date`; text by default. */
  type?: "text" | "datetime-local" | "date";
  /** For date inputs: the last day that can be picked (`yyyy-MM-dd`). */
  max?: string;
  disabled?: boolean;
};

/**
 * One labelled text, textarea, date or date-time control of a survey dialog, with its message. A date or date-time
 * also shows its value as `dd/MM/yyyy (HH:mm)` under the input, since the browser draws it in its own locale (W15-38).
 * The browser keeps no form history of this text (`survey BR-4`).
 * A text box shows what was typed while `value` means the same (spaces around it, a Mac's letters): a parent that drops
 * the space of "abc " does not take it from under the next letter, nor from a word being composed (survey-checklist AS-6).
 */
export function SurveyTextField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  required,
  optional,
  rows,
  type = "text",
  max,
  disabled,
}: SurveyTextFieldProps) {
  const t = useTranslations("OwnerLeads");
  const [raw, setRaw] = useState(value);
  const inBox = type === "text" && sameUnit(raw, value) ? raw : value;
  const change = (typed: string) => {
    setRaw(typed);
    onChange(typed);
  };
  const shown = type === "datetime-local" ? formatLocalInput(value) : type === "date" ? formatDate(value) : "";
  const shownId = `${id}-shown`;
  const describe =
    [describedBy(id, error, hint !== undefined), shown === "" ? undefined : shownId].filter(Boolean).join(" ") ||
    undefined;
  return (
    <FormField id={id} label={label} error={error} hint={hint} required={required} optional={optional}>
      {rows === undefined ? (
        <>
          <Input
            id={id}
            type={type}
            value={inBox}
            max={max}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            invalid={error !== undefined}
            aria-describedby={describe}
            aria-required={required || undefined}
            onChange={(event) => change(event.target.value)}
          />
          {shown !== "" && (
            <p id={shownId} className="mt-1 text-xs text-slate-600">
              {type === "datetime-local" ? t("survey.form.shownVietnam", { value: shown }) : shown}
            </p>
          )}
        </>
      ) : (
        <Textarea
          id={id}
          rows={rows}
          disabled={disabled}
          autoComplete="off"
          value={inBox}
          invalid={error !== undefined}
          aria-describedby={describe}
          aria-required={required || undefined}
          onChange={(event) => change(event.target.value)}
        />
      )}
    </FormField>
  );
}
