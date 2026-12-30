"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatDateTime, formatLocalInput } from "@/lib/format/vietnam-time";

import type { CommandState } from "../lib/intake-command";
import type { IntakeKey } from "../lib/labels";
import { type AcceptanceProblems, type AcceptanceValues, CHECK_NUMBERS, leadPhoneCounts, leadPhoneServes } from "../lib/paper-check-form";
import type { CheckMethod, CheckNumber, LeadSender, PaperCheckContext } from "../types";

const METHODS: readonly CheckMethod[] = ["CALL", "IN_PERSON"];
const SENDERS: readonly LeadSender[] = ["LANDLORD", "OTHER_NOT_STAFF", "STAFF"];

const choiceClass = "flex items-start gap-2 text-sm text-slate-800";
const boxClass =
  "mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

type PaperCallSectionProps = {
  /** Its phone and name are those that the landlord is asked about. */
  context: PaperCheckContext;
  values: AcceptanceValues;
  onChange(change: Partial<AcceptanceValues>): void;
  /** What the form or the server found wrong. */
  state: CommandState & { problems: AcceptanceProblems };
  words: { landlordPhone: IntakeKey; sameNumber: IntakeKey };
  nameHint: string;
};

/** How somebody spoke with the landlord, when, on which numbers, and that the name is the paper's (BR-26, 4.4). */
export function PaperCallSection({ context, values, onChange, state, words, nameHint }: PaperCallSectionProps) {
  const t = useTranslations("InventoryIntake");
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;
  const refused = (field: string) => state.fields.includes(field);
  const tick = (name: CheckNumber) =>
    onChange({ numbers: values.numbers.includes(name) ? values.numbers.filter((item) => item !== name) : [...values.numbers, name] });

  const earliest = context.earliestContactAfter ? formatDateTime(context.earliestContactAfter) : null;
  const refusedTime = () => {
    if (state.message?.key !== "errors.check-incomplete") return t("paperCheck.accept.problems.invalid");
    // The server found a time it could read, but not one that a check can have: its clock is behind this computer's, or
    // something stopped after that time. The evidence was read again since, so its earliest time is the present one.
    return earliest === null ? t("paperCheck.accept.problems.future") : t("paperCheck.accept.problems.notAfterOrFuture", { time: earliest });
  };
  const timeError =
    state.problems.contactedAt !== undefined
      ? t(`paperCheck.accept.problems.${state.problems.contactedAt}`, { time: earliest ?? "" })
      : refused("contactedAt")
        ? refusedTime()
        : undefined;
  const shownTime = formatLocalInput(values.contactedAt);

  const leadCounts = leadPhoneCounts(values.leadSentBy, context);
  const reason = context.leadPhoneReason;
  const leadPhoneNote = leadCounts ? null : reason && reason !== "NO_ANSWER" ? reason : "sender";
  const isTicked = (name: CheckNumber) => (name === "LEAD_PHONE" ? leadPhoneServes(values, context) : values.numbers.includes(name));

  return (
    <>
      <fieldset className="space-y-1.5">
        <legend className="text-small font-medium text-ink">
          {t("paperCheck.accept.method")}
          <span aria-hidden="true" className="ml-0.5 text-error">
            *
          </span>
        </legend>
        {METHODS.map((method) => (
          <label key={method} className={choiceClass}>
            <input
              type="radio"
              name={id("method")}
              className={boxClass}
              checked={values.method === method}
              onChange={() => onChange({ method })}
            />
            <span className="min-w-0 break-words">{t(`paperCheck.accept.${method}`)}</span>
          </label>
        ))}
      </fieldset>
      <FormField
        id={id("contactedAt")}
        label={t(values.method === "IN_PERSON" ? "paperCheck.accept.metAt" : "paperCheck.accept.calledAt")}
        required
        error={timeError}
        hint={shownTime === "" ? undefined : shownTime}
      >
        <Input
          compact
          id={id("contactedAt")}
          type="datetime-local"
          autoComplete="off"
          value={values.contactedAt}
          invalid={timeError !== undefined}
          aria-required
          aria-describedby={describedBy(id("contactedAt"), timeError, shownTime !== "")}
          onChange={(event) => onChange({ contactedAt: event.target.value })}
        />
      </FormField>
      <FormField id={id("leadSentBy")} label={t("paperCheck.accept.leadSentBy")} required>
        <Select
          compact
          id={id("leadSentBy")}
          value={values.leadSentBy}
          aria-required
          onChange={(event) => onChange({ leadSentBy: event.target.value as AcceptanceValues["leadSentBy"] })}
        >
          <option value="">{t("paperCheck.accept.senderPlaceholder")}</option>
          {SENDERS.map((sender) => (
            <option key={sender} value={sender}>
              {t(`paperCheck.accept.${sender}`)}
            </option>
          ))}
        </Select>
      </FormField>
      {values.method === "CALL" && (
        <fieldset aria-describedby={refused("numbersUsed") ? id("numbers-error") : undefined} className="space-y-1.5">
          <legend className="text-small font-medium text-ink">
            {t("paperCheck.accept.numbers")}
            <span aria-hidden="true" className="ml-0.5 text-error">
              *
            </span>
          </legend>
          {context.sameAsLeadPhone === true && leadCounts && (
            <p className="text-xs text-slate-500">{t(words.sameNumber)}</p>
          )}
          {CHECK_NUMBERS.map((name) => {
            const off = name === "LEAD_PHONE" && !leadCounts;
            return (
              <div key={name}>
                <label className={choiceClass}>
                  <input
                    type="checkbox"
                    className={boxClass}
                    checked={isTicked(name)}
                    disabled={off}
                    aria-invalid={refused("numbersUsed") || undefined}
                    aria-describedby={off ? id("leadPhone") : undefined}
                    onChange={() => tick(name)}
                  />
                  <span className="min-w-0 break-words">{t(name === "LANDLORD_PHONE" ? words.landlordPhone : `paperCheck.accept.${name}`, { phone: context.storedPhone ?? "" })}</span>
                </label>
                {off && leadPhoneNote !== null && (
                  <p id={id("leadPhone")} className="pl-6 text-xs text-slate-500">
                    {t(`paperCheck.accept.leadPhone.${leadPhoneNote}`)}
                  </p>
                )}
              </div>
            );
          })}
          {refused("numbersUsed") && (
            <p id={id("numbers-error")} className="text-small text-error">
              {t("paperCheck.accept.problems.numbers")}
            </p>
          )}
        </fieldset>
      )}
      <div>
        <label className={choiceClass}>
          <input
            type="checkbox"
            className={boxClass}
            checked={values.nameMatchesPaper}
            aria-invalid={refused("nameMatchesPaper") || undefined}
            aria-describedby={refused("nameMatchesPaper") ? `${id("name-error")} ${id("name-hint")}` : id("name-hint")}
            onChange={(event) => onChange({ nameMatchesPaper: event.target.checked })}
          />
          <span className="min-w-0 break-words">
            {t("paperCheck.accept.name", { name: context.nameAfterCheck ?? "" })}
          </span>
          <span aria-hidden="true" className="ml-0.5 text-error">
            *
          </span>
        </label>
        {refused("nameMatchesPaper") && (
          <p id={id("name-error")} className="text-small text-error">
            {t("paperCheck.accept.problems.name")}
          </p>
        )}
        <p id={id("name-hint")} className="pl-6 text-xs text-slate-500">
          {nameHint}
        </p>
      </div>
    </>
  );
}
