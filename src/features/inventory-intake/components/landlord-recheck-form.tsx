"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";

import { REASON_MAX } from "../lib/intake-text";
import type { IntakeKey } from "../lib/labels";
import {
  recheckBody,
  recheckContext,
  recheckMissing,
  recheckOffer,
  recheckProblems,
  type RecheckValues,
  withOutcome,
} from "../lib/landlord-recheck-form";
import type { SendLandlordCheck } from "../lib/paper-check-flow";
import { type AcceptanceProblems, LEAD_SENDERS } from "../lib/paper-check-form";
import { checkLandlordContact } from "../services/landlord-api";
import type { PaperCheckContext } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { PaperCallSection } from "./paper-call-section";
import { useErrorFocus } from "./use-error-focus";

type LandlordRecheckFormProps = {
  context: PaperCheckContext;
  values: RecheckValues;
  onChange(values: RecheckValues): void;
  /** The check is stored: nothing typed about it is kept. */
  onStored(): void;
  send: SendLandlordCheck;
};

type FormState = CommandState & { problems: AcceptanceProblems };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {} };
/** Fields of the answer that stand at a control of the call; anything else is said above the form. */
const CALL_FIELDS = ["contactedAt", "numbersUsed", "nameMatchesPaper"];
const CALL_WORDS = { landlordPhone: "recheck.phoneAfter", sameNumber: "recheck.sameNumber" } as const;

const REFUSALS: Partial<Record<IntakeKey, IntakeKey>> = {
  "errors.check-not-allowed-paper": "recheck.notAllowed",
  "paperCheck.contactNotAccepted": "recheck.failed.number",
  "errors.check-incomplete": "recheck.failed.incomplete",
  "errors.number-used": "recheck.failed.taken",
  "errors.number-waiting": "recheck.failed.taken",
  "errors.number-taken": "recheck.failed.taken",
};

/** What a second person found about a changed contact (BR-29). The panel holds the values, as for an acceptance. */
export function LandlordRecheckForm({ context, values, onChange, onStored, send }: LandlordRecheckFormProps) {
  const t = useTranslations("InventoryIntake");
  const { leadId, busy } = useIntake();
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;
  const missing = recheckMissing(values, context);
  const { outcomes, obstacles } = recheckOffer(context);
  const staff = values.outcome === "STAFF_SENT_LEAD";
  const checks = values.outcome !== "" && !staff;

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    if (missing.length > 0) return INITIAL;
    const problems = recheckProblems(values, context, Date.now());
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems };
    const outcome = await send(() => checkLandlordContact(leadId, recheckBody(values, context)), {
      done: staff ? "recheck.staffStored" : "recheck.stored",
      words: REFUSALS,
      finishes: !staff,
      onStored,
    });
    return { ...outcome, problems: {} };
  }, INITIAL);
  useIntakeLock("landlordRecheck", pending);
  const formRef = useErrorFocus(state);

  const basisError =
    state.problems.basis !== undefined
      ? t(`text.${state.problems.basis}`)
      : state.fields.includes("basis")
        ? t("paperCheck.accept.problems.basis")
        : undefined;
  const atAControl = basisError !== undefined || (checks && CALL_FIELDS.some((field) => state.fields.includes(field)));

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={id("title")} className="space-y-3">
      <h3 id={id("title")} className="text-sm font-semibold text-slate-900">
        {t("recheck.title")}
      </h3>
      {state.message !== null && !atAControl && <IntakeMessage value={state.message} />}
      <div className="space-y-1 text-sm text-slate-700">
        <p>{t("recheck.ends")}</p>
        <p>{t("recheck.notReached")}</p>
        <p>{t("recheck.stranger")}</p>
        {obstacles.map((obstacle) => (
          <p key={obstacle} className="font-medium text-slate-900">
            {t(`recheck.obstacles.${obstacle}`)}
          </p>
        ))}
      </div>
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
        <fieldset className="space-y-1.5">
          <legend className="text-small font-medium text-ink">
            {t("recheck.outcome")}
            <span aria-hidden="true" className="ml-0.5 text-error">
              *
            </span>
          </legend>
          {outcomes.map((outcome) => (
            <label key={outcome} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name={id("outcome")}
                className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
                checked={values.outcome === outcome}
                onChange={() => onChange(withOutcome(values, outcome))}
              />
              <span className="min-w-0 break-words">{t(`recheck.${outcome}`)}</span>
            </label>
          ))}
        </fieldset>
        {staff && <p className="text-sm text-slate-700">{t("recheck.staffHint")}</p>}
        {checks && (
          <PaperCallSection
            context={recheckContext(context, values.outcome)}
            values={values}
            onChange={(change) => onChange({ ...values, ...change })}
            state={state}
            words={CALL_WORDS}
            senders={LEAD_SENDERS}
            nameHint={t("recheck.nameHint")}
          />
        )}
        {values.outcome !== "" && (
          <FormField id={id("basis")} label={t("paperCheck.accept.basis")} required error={basisError} hint={t("paperCheck.accept.basisHint")}>
            <Textarea
              id={id("basis")}
              rows={3}
              autoComplete="off"
              maxLength={REASON_MAX * 2}
              value={values.basis}
              invalid={basisError !== undefined}
              aria-required
              aria-describedby={describedBy(id("basis"), basisError, true)}
              onChange={(event) => onChange({ ...values, basis: event.target.value })}
            />
          </FormField>
        )}
      </fieldset>
      {/* Always there: the button is off and takes no focus, so a screen reader hears here what is still missing. */}
      <p id={id("missing")} role="status" className="text-sm text-slate-600">
        {missing.length > 0 &&
          t("paperCheck.accept.missing", {
            parts: missing
              .map((part) => t(part === "outcome" || part === "landlordNumber" ? `recheck.parts.${part}` : `paperCheck.accept.parts.${part}`))
              .join(", "),
          })}
      </p>
      <Button type="submit" pending={pending} disabled={busy || missing.length > 0} aria-describedby={missing.length > 0 ? id("missing") : undefined}>
        {pending ? t("paperCheck.accept.saving") : t("recheck.submit")}
      </Button>
    </form>
  );
}
