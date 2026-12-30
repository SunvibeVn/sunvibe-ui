"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { todayInVietnam } from "@/lib/format/vietnam-time";

import {
  correctionBody,
  correctionDiffers,
  type CorrectionProblems,
  correctionProblems,
  type CorrectionValues,
  shownPaper,
} from "../lib/landlord-correction-form";
import { NAME_MAX, type PaperValues } from "../lib/landlord-evidence-form";
import type { IntakeLandlord, LandlordCorrectionInput } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { LandlordDocumentSection } from "./landlord-document-section";
import { useErrorFocus } from "./use-error-focus";

type LandlordCorrectionFormProps = {
  landlord: IntakeLandlord;
  values: CorrectionValues;
  onChange(change: CorrectionValues): void;
  send(input: LandlordCorrectionInput): Promise<CommandState>;
};

type FormState = CommandState & { problems: CorrectionProblems };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {} };
const FIELDS: readonly (keyof PaperValues)[] = ["fullName", "documentType", "documentDate", "fileReference"];

/** What the paper says after all (BR-29). It stops this property alone, and the new evidence waits for a check (PL-5). */
export function LandlordCorrectionForm({ landlord, values, onChange, send }: LandlordCorrectionFormProps) {
  const t = useTranslations("InventoryIntake");
  const { block, busy } = useIntake();
  const prefix = useId();
  const shown = { ...shownPaper(landlord), ...values };

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    const problems = correctionProblems(values, landlord, todayInVietnam());
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems };
    if (!correctionDiffers(values, landlord)) return { message: { key: "errors.unchanged" }, fields: [], problems: {} };
    return { ...(await send(correctionBody(values, landlord, block))), problems: {} };
  }, INITIAL);
  useIntakeLock("landlordCorrection", pending);
  const formRef = useErrorFocus(state);

  const errorOf = (field: keyof PaperValues): string | undefined => {
    const problem = state.problems[field];
    if (problem !== undefined) return t(`landlord.form.problems.${problem}`);
    if (!state.fields.includes(field)) return undefined;
    return t(field === "fileReference" ? "landlord.form.problems.reference" : "landlord.form.problems.invalid");
  };
  const message = FIELDS.some((field) => state.fields.includes(field)) ? null : state.message;
  const common = (field: keyof PaperValues, hasHint: boolean) => {
    const id = `${prefix}-${field}`;
    const error = errorOf(field);
    return {
      id,
      value: shown[field],
      invalid: error !== undefined,
      autoComplete: "off",
      "aria-required": true,
      "aria-describedby": describedBy(id, error, hasHint),
      onChange: (event: { target: { value: string } }) => onChange({ [field]: event.target.value }),
    };
  };

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={`${prefix}-title`} className="space-y-3 border-t border-slate-200 pt-3">
      <h3 id={`${prefix}-title`} className="text-sm font-semibold text-slate-900">
        {t("correction.title")}
      </h3>
      <p className="text-sm text-slate-700">{t("correction.noNumber")}</p>
      {message !== null && <IntakeMessage value={message} />}
      <fieldset disabled={pending} className="grid min-w-0 max-w-xl gap-3 sm:grid-cols-2">
        <FormField id={`${prefix}-fullName`} label={t("landlord.form.fullName")} required error={errorOf("fullName")} hint={t("landlord.form.fullNameHint")}>
          <Input compact type="text" spellCheck={false} maxLength={NAME_MAX * 2} {...common("fullName", true)} />
        </FormField>
        <LandlordDocumentSection common={common} errorOf={errorOf} />
      </fieldset>
      <p className="max-w-xl text-sm font-medium text-slate-900">
        {t(block.status === "COMPLETED" ? "correction.stops.result" : "correction.stops.open")}
      </p>
      <Button type="submit" pending={pending} disabled={busy}>
        {pending ? t("contact.saving") : t("correction.submit")}
      </Button>
    </form>
  );
}
