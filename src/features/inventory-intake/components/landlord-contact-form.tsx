"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

import {
  contactBody,
  contactDiffers,
  type ContactProblems,
  contactProblems,
  type ContactValues,
  deadEndOf,
  shownContact,
} from "../lib/landlord-contact-form";
import { NAME_MAX, PHONE_BOX_MAX } from "../lib/landlord-evidence-form";
import type { IntakeLandlord, LandlordCheckLeft, LandlordContactInput } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { LandlordPauseNotice } from "./landlord-pause-notice";
import { useErrorFocus } from "./use-error-focus";

type LandlordContactFormProps = {
  landlord: IntakeLandlord;
  left: LandlordCheckLeft;
  values: ContactValues;
  onChange(change: ContactValues): void;
  confirmed: boolean;
  onConfirm(confirmed: boolean): void;
  send(input: LandlordContactInput): Promise<CommandState>;
};

type FormState = CommandState & { problems: ContactProblems };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {} };
const FIELDS = ["fullName", "phone"] as const;

/** A new name or number of the landlord (BR-29). It waits until somebody else has checked it; the old one stays until then. */
export function LandlordContactForm({ landlord, left, values, onChange, confirmed, onConfirm, send }: LandlordContactFormProps) {
  const t = useTranslations("InventoryIntake");
  const { busy } = useIntake();
  const prefix = useId();
  const shown = { ...shownContact(landlord), ...values };
  const open = deadEndOf(left) === null || confirmed;

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    if (!open) return INITIAL;
    const problems = contactProblems(values, landlord);
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems };
    if (!contactDiffers(values, landlord)) return { message: { key: "errors.unchanged" }, fields: [], problems: {} };
    return { ...(await send(contactBody(values, landlord, confirmed))), problems: {} };
  }, INITIAL);
  useIntakeLock("landlordContact", pending);
  const formRef = useErrorFocus(state);

  const errorOf = (field: (typeof FIELDS)[number]): string | undefined => {
    const problem = state.problems[field];
    if (problem !== undefined) return t(`landlord.form.problems.${problem}`);
    if (!state.fields.includes(field)) return undefined;
    if (field === "fullName") return t("landlord.form.problems.invalid");
    return t(state.message?.key === "errors.contact-not-accepted" ? "landlord.form.problems.phoneNotAccepted" : "landlord.form.problems.phone");
  };
  const message = FIELDS.some((field) => state.fields.includes(field)) ? null : state.message;
  const common = (field: (typeof FIELDS)[number]) => {
    const id = `${prefix}-${field}`;
    const error = errorOf(field);
    return {
      id,
      value: shown[field],
      invalid: error !== undefined,
      autoComplete: "off",
      "aria-describedby": describedBy(id, error),
      onChange: (event: { target: { value: string } }) => onChange({ [field]: event.target.value }),
    };
  };

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={`${prefix}-title`} className="space-y-3 border-t border-slate-200 pt-3">
      <h3 id={`${prefix}-title`} className="text-sm font-semibold text-slate-900">
        {t("contact.change.title")}
      </h3>
      <p className="text-sm text-slate-700">{t("contact.change.intro")}</p>
      {message !== null && <IntakeMessage value={message} />}
      <fieldset disabled={pending} className="grid min-w-0 max-w-xl gap-3 sm:grid-cols-2">
        <FormField id={`${prefix}-fullName`} label={t("contact.change.fullName")} error={errorOf("fullName")}>
          <Input compact type="text" maxLength={NAME_MAX * 2} {...common("fullName")} spellCheck={false} />
        </FormField>
        <FormField id={`${prefix}-phone`} label={t("contact.change.phone")} error={errorOf("phone")}>
          <Input compact type="text" inputMode="tel" maxLength={PHONE_BOX_MAX} {...common("phone")} spellCheck={false} />
        </FormField>
      </fieldset>
      <LandlordPauseNotice homes={landlord.managed?.affectedProperties ?? 0} left={left} confirmed={confirmed} onConfirm={onConfirm} disabled={pending} />
      <Button type="submit" pending={pending} disabled={busy || !open}>
        {pending ? t("contact.saving") : t("contact.change.submit")}
      </Button>
    </form>
  );
}
