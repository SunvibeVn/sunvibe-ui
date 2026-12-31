"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { REASON_MAX } from "../lib/intake-text";
import type { SendPaperCheck } from "../lib/paper-check-flow";
import {
  acceptanceBody,
  type AcceptanceProblems,
  acceptanceProblems,
  type AcceptanceValues,
  LEAD_SENDERS,
  missingParts,
  needsStillWanted,
  stoppedCodes,
} from "../lib/paper-check-form";
import { wrongNameHint } from "../lib/paper-check-model";
import { acceptPaper } from "../services/landlord-api";
import type { PaperCheckContext } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { PaperCallSection } from "./paper-call-section";
import { useErrorFocus } from "./use-error-focus";

/** Fields of the answer that stand at a control here; anything else is said above the form. */
const FIELDS = ["contactedAt", "numbersUsed", "nameMatchesPaper", "basis"];
/** The choice "None of them", as an option; a code never reads like this. */
const NONE_OF_THEM = "-";

/** The number to reach is the one in the record as it stands. */
const WORDS = { landlordPhone: "paperCheck.accept.LANDLORD_PHONE", sameNumber: "paperCheck.accept.sameNumber" } as const;

const choiceClass = "flex items-start gap-2 text-sm text-slate-800";
const boxClass =
  "mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

type PaperAcceptanceFormProps = {
  context: PaperCheckContext;
  values: AcceptanceValues;
  onChange(change: Partial<AcceptanceValues>): void;
  send: SendPaperCheck;
};

type FormState = CommandState & { problems: AcceptanceProblems };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {} };

/**
 * What the checker states before the evidence is accepted (BR-26, 4.4). The button stays off until every part is given. The
 * panel holds the values, because a read may take this form away and bring it back (P7-D10).
 */
export function PaperAcceptanceForm({ context, values, onChange, send }: PaperAcceptanceFormProps) {
  const t = useTranslations("InventoryIntake");
  const { leadId, busy } = useIntake();
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;
  const missing = missingParts(values, context);

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    if (missing.length > 0) return INITIAL;
    const problems = acceptanceProblems(values, Date.now(), context.earliestContactAfter);
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems };
    const outcome = await send(() => acceptPaper(leadId, acceptanceBody(values, context)), "paperCheck.accepted");
    return { ...outcome, problems: {} };
  }, INITIAL);
  useIntakeLock("paperAcceptance", pending);
  const formRef = useErrorFocus(state);

  const refused = (field: string) => state.fields.includes(field);
  const codes = stoppedCodes(context);
  const asksStillWanted = needsStillWanted(values, context);
  const homeError = refused("stoppedPropertyCode") && codes.length > 0 ? t("paperCheck.accept.problems.askNow") : undefined;
  const wantedError = refused("stillWantsAdvertising") && asksStillWanted ? t("paperCheck.accept.problems.askNow") : undefined;
  const basisError =
    state.problems.basis !== undefined ? t(`text.${state.problems.basis}`) : refused("basis") ? t("paperCheck.accept.problems.basis") : undefined;
  const atAControl = FIELDS.some(refused) || homeError !== undefined || wantedError !== undefined;
  // Refused at a question that the newer evidence no longer asks: no control is left to say it at.
  const notAskedAnyMore = refused("stoppedPropertyCode") || refused("stillWantsAdvertising");
  const message =
    atAControl || state.message === null
      ? null
      : notAskedAnyMore
        ? { ...state.message, key: "paperCheck.accept.stopsChanged" as const }
        : state.message;
  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={id("title")} className="space-y-3">
      <h3 id={id("title")} className="text-sm font-semibold text-slate-900">
        {t("paperCheck.accept.title")}
      </h3>
      {message !== null && <IntakeMessage value={message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
        <PaperCallSection context={context} values={values} onChange={onChange} state={state} words={WORDS} senders={LEAD_SENDERS} nameHint={t(`paperCheck.accept.nameHint.${wrongNameHint(context)}`)} />
        {codes.length > 0 && (
          <FormField id={id("stoppedHome")} label={t("paperCheck.accept.stoppedHome")} required error={homeError}>
            <Select
              compact
              id={id("stoppedHome")}
              value={values.stoppedCode === "" ? NONE_OF_THEM : (codes.find((code) => code === values.stoppedCode) ?? "")}
              invalid={homeError !== undefined}
              aria-required
              aria-describedby={describedBy(id("stoppedHome"), homeError)}
              // Another property: what was said about the one before is not said about this one.
              onChange={({ target: { value } }) =>
                onChange({ stoppedCode: value === "" ? undefined : value === NONE_OF_THEM ? "" : value, stillWanted: undefined })
              }
            >
              <option value="">{t("paperCheck.accept.choose")}</option>
              {codes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
              <option value={NONE_OF_THEM}>{t("paperCheck.accept.noneOfThem")}</option>
            </Select>
          </FormField>
        )}
        {asksStillWanted && (
          <fieldset aria-describedby={wantedError === undefined ? undefined : id("wanted-error")} className="space-y-1.5">
            <legend className="text-small font-medium text-ink">
              {t("paperCheck.accept.stillWanted")}
              <span aria-hidden="true" className="ml-0.5 text-error">
                *
              </span>
            </legend>
            {[true, false].map((answer) => (
              <label key={String(answer)} className={choiceClass}>
                <input
                  type="radio"
                  name={id("stillWanted")}
                  className={boxClass}
                  checked={values.stillWanted === answer}
                  data-invalid={wantedError !== undefined || undefined}
                  onChange={() => onChange({ stillWanted: answer })}
                />
                <span className="min-w-0 break-words">{t(answer ? "paperCheck.accept.yes" : "paperCheck.accept.no")}</span>
              </label>
            ))}
            {wantedError !== undefined && (
              <p id={id("wanted-error")} className="text-small text-error">
                {wantedError}
              </p>
            )}
          </fieldset>
        )}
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
            onChange={(event) => onChange({ basis: event.target.value })}
          />
        </FormField>
      </fieldset>
      {/* Always there: the button is off and takes no focus, so a screen reader hears here what is still missing. */}
      <p id={id("missing")} role="status" className="text-sm text-slate-600">
        {missing.length > 0 && t("paperCheck.accept.missing", { parts: missing.map((part) => t(`paperCheck.accept.parts.${part}`)).join(", ") })}
      </p>
      <Button
        type="submit"
        pending={pending}
        disabled={busy || missing.length > 0}
        aria-describedby={missing.length > 0 ? id("missing") : undefined}
      >
        {pending ? t("paperCheck.accept.saving") : t("paperCheck.accept.submit")}
      </Button>
    </form>
  );
}
