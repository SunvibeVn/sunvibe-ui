"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { todayInVietnam } from "@/lib/format/vietnam-time";
import { keepFormValues } from "@/lib/utils/keep-form-values";

import {
  chosenTarget,
  everythingGone,
  withdrawalBody,
  type WithdrawalProblems,
  withdrawalProblems,
  type WithdrawalValues,
} from "../lib/landlord-withdrawal-form";
import type { WithdrawalOffer } from "../lib/landlord-withdrawal-model";
import type { LandlordWithdrawalInput, WithdrawalChannel, WithdrawalInformant } from "../types";

import { useIntakeAround, useIntakeLock } from "./intake-context";
import { useErrorFocus } from "./use-error-focus";

const CHANNELS: readonly WithdrawalChannel[] = ["PHONE_CALL", "IN_PERSON", "MESSAGE", "EMAIL", "OTHER"];
const INFORMANTS: readonly WithdrawalInformant[] = ["LANDLORD", "OTHER_PERSON"];

type LandlordWithdrawalFormProps = {
  offer: WithdrawalOffer;
  values: WithdrawalValues;
  onChange(change: Partial<WithdrawalValues>): void;
  /** Sends the withdrawal and answers what stands at a field; anything else is said above this form. */
  send(input: LandlordWithdrawalInput): Promise<WithdrawalProblems>;
};

/**
 * What the landlord said (BR-30, 4.7). It takes effect at once, so the button names what stops, with the number of homes
 * (P8-D14). A read that comes meanwhile can change that number; what was chosen stays.
 */
export function LandlordWithdrawalForm({ offer, values, onChange, send }: LandlordWithdrawalFormProps) {
  const t = useTranslations("InventoryIntake");
  const busy = useIntakeAround()?.busy === true;
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;
  const target = chosenTarget(values, offer);
  const gone = everythingGone(values, offer);
  /** The evidence that "everything" goes by now; undefined when it is not offered. */
  const evidence = offer.everything?.proofId;

  const [problems, dispatch, pending] = useActionState(async (): Promise<WithdrawalProblems> => {
    const body = withdrawalBody(values, offer);
    if (body === null) return {};
    const found = withdrawalProblems(values, todayInVietnam());
    return Object.keys(found).length > 0 ? found : send(body);
  }, {});
  useIntakeLock("withdrawal", pending);
  const formRef = useErrorFocus(problems);
  // Opened by a press: the first field takes the focus of the button that is gone.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input")?.focus();
  }, [formRef]);

  const errorOf = (field: keyof WithdrawalProblems) => {
    const problem = problems[field];
    return problem === undefined ? undefined : t(`withdrawal.form.problems.${problem}`);
  };
  const common = (field: keyof WithdrawalProblems) => ({
    id: id(field),
    value: values[field],
    invalid: problems[field] !== undefined,
    "aria-required": true,
    "aria-describedby": describedBy(id(field), errorOf(field)),
  });

  return (
    // The lead page has no lock that draws the form again after its action, so the two lists would look empty (React's reset).
    <form ref={formRef} action={dispatch} onReset={keepFormValues} noValidate className="space-y-3">
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
        {/* What was chosen stays in sight when a newer read no longer offers it. */}
        {offer.property && (offer.everything !== null || values.everything !== undefined) && (
          <fieldset className="space-y-1.5">
            <legend className="text-small font-medium text-ink">{t("withdrawal.form.what")}</legend>
            {[
              { scope: "property", checked: typeof values.everything !== "string", disabled: false, chosen: null } as const,
              // Chosen for evidence that another one replaced, it is not chosen any more.
              { scope: "everything", checked: typeof values.everything === "string" && !(gone && evidence), disabled: !evidence, chosen: evidence } as const,
            ].map(({ scope, checked, disabled, chosen }) => (
              <label key={scope} className="flex items-start gap-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name={id("what")}
                  className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => onChange({ everything: chosen })}
                />
                <span className="min-w-0 break-words">{t(`withdrawal.form.${scope}`)}</span>
              </label>
            ))}
          </fieldset>
        )}
        <FormField id={id("toldOn")} label={t("withdrawal.form.toldOn")} required error={errorOf("toldOn")}>
          <Input
            compact
            type="date"
            autoComplete="off"
            max={todayInVietnam()}
            {...common("toldOn")}
            onChange={(event) => onChange({ toldOn: event.target.value })}
          />
        </FormField>
        <FormField id={id("channel")} label={t("withdrawal.form.channel")} required error={errorOf("channel")}>
          <Select compact {...common("channel")} onChange={(event) => onChange({ channel: event.target.value as WithdrawalValues["channel"] })}>
            <option value="">{t("withdrawal.form.choose")}</option>
            {CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {t(`withdrawal.channel.${channel}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={id("informant")} label={t("withdrawal.form.informant")} required error={errorOf("informant")}>
          <Select compact {...common("informant")} onChange={(event) => onChange({ informant: event.target.value as WithdrawalValues["informant"] })}>
            <option value="">{t("withdrawal.form.choose")}</option>
            {INFORMANTS.map((informant) => (
              <option key={informant} value={informant}>
                {t(`withdrawal.informant.${informant}`)}
              </option>
            ))}
          </Select>
        </FormField>
      </fieldset>
      <div className="max-w-xl space-y-1 text-sm text-slate-700">
        <p>{t("withdrawal.form.askForMore")}</p>
        <p>{t("withdrawal.form.onlyAdvertising")}</p>
        {/* Managers alone get the list of withdrawals, also an empty one: that tells the two apart. */}
        {offer.everything === null && (
          <p>{t(offer.recorded === null ? "withdrawal.form.everythingAsSale" : "withdrawal.form.everythingAsManager")}</p>
        )}
        {target === null && !gone && <p>{t("withdrawal.form.accountTold")}</p>}
        <p className="font-medium text-slate-900">{t("withdrawal.form.atOnce")}</p>
        {gone && <p id={id("gone")}>{t(evidence ? "withdrawal.form.everythingMoved" : "withdrawal.form.everythingGone")}</p>}
      </div>
      <Button type="submit" pending={pending} disabled={busy || gone} aria-describedby={gone ? id("gone") : undefined}>
        {pending
          ? t("withdrawal.form.saving")
          : target === null && !gone
            ? t("withdrawal.form.submitProperty")
            : t("withdrawal.form.submitEverything", { count: target?.homes ?? 0 })}
      </Button>
    </form>
  );
}
