"use client";

import { useTranslations } from "next-intl";
import { type Dispatch, type SetStateAction, useActionState, useEffect, useId, useRef } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { todayInVietnam } from "@/lib/format/vietnam-time";

import {
  EMPTY_EVIDENCE,
  evidenceBody,
  type EvidenceField,
  type EvidenceProblems,
  evidenceProblems,
  type EvidenceValues,
  NAME_MAX,
} from "../lib/landlord-evidence-form";
import { DOCUMENT_TYPE_LABEL } from "../lib/paper-owner-text";
import { toIntakeUiError } from "../services/intake-api";
import { putLandlordEvidence } from "../services/landlord-api";
import type { PaperDocumentType } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeCommand, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { useErrorFocus } from "./use-error-focus";

const DOCUMENT_TYPES = Object.keys(DOCUMENT_TYPE_LABEL) as PaperDocumentType[];
const FIELDS = Object.keys(EMPTY_EVIDENCE) as EvidenceField[];
/** Room for marks between the digits; the rules look at the text without them. */
const PHONE_BOX_MAX = 30;
const REFERENCE_BOX_MAX = 30;

type FormState = CommandState & { problems: EvidenceProblems };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {} };

type LandlordEvidenceFormProps = {
  values: EvidenceValues;
  onChange: Dispatch<SetStateAction<EvidenceValues>>;
  /** The evidence is stored: nothing typed is kept. */
  onRecorded(): void;
  /** The server takes no evidence on paper here any more. */
  onClosed(): void;
  /** Opened by a press: the first field takes the focus of the button that is gone. */
  focusOnOpen: boolean;
};

/** What the paper says (PU-1): five fields, no photo, no identity number. A refusal of the phone never says why (PA-4). */
export function LandlordEvidenceForm({ values, onChange, onRecorded, onClosed, focusOnOpen }: LandlordEvidenceFormProps) {
  const t = useTranslations("InventoryIntake");
  const { leadId, block, apply, notify, busy } = useIntake();
  const run = useIntakeCommand();
  const prefix = useId();
  const neverId = `${prefix}-never`;

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    const problems = evidenceProblems(values, todayInVietnam());
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems };
    const outcome = await run(
      async () => {
        const result = await putLandlordEvidence(leadId, evidenceBody(values, block.version));
        if (toIntakeUiError(result)?.kind === "path-closed") onClosed();
        return result;
      },
      (answer) => {
        onRecorded();
        apply(answer);
        notify({ key: "landlord.form.recorded" }, "success");
      },
    );
    return { ...outcome, problems: {} };
  }, INITIAL);
  useIntakeLock("landlord", pending);
  const formRef = useErrorFocus(state);

  const openedByPress = useRef(focusOnOpen);
  useEffect(() => {
    if (openedByPress.current) formRef.current?.querySelector<HTMLElement>("input")?.focus();
  }, [formRef]);

  const errorOf = (field: EvidenceField): string | undefined => {
    const problem = state.problems[field];
    if (problem !== undefined) return t(`landlord.form.problems.${problem}`);
    if (!state.fields.includes(field)) return undefined;
    if (field === "phone") {
      return t(state.message?.key === "errors.contact-not-accepted" ? "landlord.form.problems.phoneNotAccepted" : "landlord.form.problems.phone");
    }
    return t(field === "fileReference" ? "landlord.form.problems.reference" : "landlord.form.problems.invalid");
  };
  /** What a field in error does not say by itself; beside one, the field alone speaks and takes the focus. */
  const message = FIELDS.some((field) => state.fields.includes(field)) ? null : state.message;
  const common = (field: EvidenceField, hasHint: boolean) => {
    const id = `${prefix}-${field}`;
    const error = errorOf(field);
    return {
      id,
      value: values[field],
      invalid: error !== undefined,
      autoComplete: "off",
      "aria-required": true,
      "aria-describedby": describedBy(id, error, hasHint),
      onChange: (event: { target: { value: string } }) => {
        const { value } = event.target;
        onChange((prev) => ({ ...prev, [field]: value }));
      },
    };
  };

  return (
    <form ref={formRef} action={dispatch} noValidate aria-describedby={neverId} className="space-y-3">
      {message !== null && <IntakeMessage value={message} />}
      <p id={neverId} className="text-sm text-slate-600">
        {t("landlord.form.never")}
      </p>
      <fieldset disabled={pending} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <FormField id={`${prefix}-fullName`} label={t("landlord.form.fullName")} required error={errorOf("fullName")} hint={t("landlord.form.fullNameHint")}>
          <Input compact type="text" spellCheck={false} maxLength={NAME_MAX * 2} {...common("fullName", true)} />
        </FormField>
        <FormField id={`${prefix}-phone`} label={t("landlord.form.phone")} required error={errorOf("phone")} hint={t("landlord.form.phoneHint")}>
          <Input compact type="text" inputMode="tel" spellCheck={false} maxLength={PHONE_BOX_MAX} {...common("phone", true)} />
        </FormField>
        <FormField
          id={`${prefix}-documentType`}
          label={t("landlord.form.documentType")}
          required
          error={errorOf("documentType")}
          hint={t("landlord.form.documentTypeHint")}
        >
          <Select compact {...common("documentType", true)}>
            <option value="">{t("landlord.form.documentTypePlaceholder")}</option>
            {DOCUMENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(DOCUMENT_TYPE_LABEL[value])}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={`${prefix}-documentDate`} label={t("landlord.form.documentDate")} required error={errorOf("documentDate")}>
          <Input compact type="date" max={todayInVietnam()} {...common("documentDate", false)} />
        </FormField>
        <FormField
          id={`${prefix}-fileReference`}
          label={t("landlord.form.fileReference")}
          required
          error={errorOf("fileReference")}
          hint={t("landlord.form.fileReferenceHint")}
        >
          <Input
            compact
            type="text"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={REFERENCE_BOX_MAX}
            {...common("fileReference", true)}
          />
        </FormField>
      </fieldset>
      <Button type="submit" pending={pending} disabled={busy}>
        {pending ? t("landlord.form.saving") : t("landlord.form.submit")}
      </Button>
    </form>
  );
}
