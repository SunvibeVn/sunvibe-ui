"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, formatLocalInput } from "@/lib/format/vietnam-time";

import { REASON_MAX } from "../lib/intake-text";
import type { SendPaperCheck } from "../lib/paper-check-flow";
import {
  acceptanceBody,
  type AcceptanceProblems,
  acceptanceProblems,
  type AcceptanceValues,
  CHECK_NUMBERS,
  leadPhoneCounts,
  leadPhoneServes,
  missingParts,
  needsStillWanted,
  stoppedCodes,
} from "../lib/paper-check-form";
import { wrongNameHint } from "../lib/paper-check-model";
import { acceptPaper } from "../services/landlord-api";
import type { CheckMethod, CheckNumber, LeadSender, PaperCheckContext } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { useErrorFocus } from "./use-error-focus";

const METHODS: readonly CheckMethod[] = ["CALL", "IN_PERSON"];
const SENDERS: readonly LeadSender[] = ["LANDLORD", "OTHER_NOT_STAFF", "STAFF"];
/** Fields of the answer that stand at a control here; anything else is said above the form. */
const FIELDS = ["contactedAt", "numbersUsed", "nameMatchesPaper", "basis"];
/** The choice "None of them", as an option; a code never reads like this. */
const NONE_OF_THEM = "-";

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

  const tick = (name: CheckNumber) =>
    onChange({ numbers: values.numbers.includes(name) ? values.numbers.filter((item) => item !== name) : [...values.numbers, name] });

  const refused = (field: string) => state.fields.includes(field);
  const codes = stoppedCodes(context);
  const asksStillWanted = needsStillWanted(values, context);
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
  const shownTime = formatLocalInput(values.contactedAt);

  const leadCounts = leadPhoneCounts(values.leadSentBy, context);
  const reason = context.leadPhoneReason;
  const leadPhoneNote = leadCounts ? null : reason && reason !== "NO_ANSWER" && reason !== "NO_EARLIER_EVIDENCE" ? reason : "sender";
  const isTicked = (name: CheckNumber) => (name === "LEAD_PHONE" ? leadPhoneServes(values, context) : values.numbers.includes(name));

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={id("title")} className="space-y-3">
      <h3 id={id("title")} className="text-sm font-semibold text-slate-900">
        {t("paperCheck.accept.title")}
      </h3>
      {message !== null && <IntakeMessage value={message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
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
              <p className="text-xs text-slate-500">{t("paperCheck.accept.sameNumber")}</p>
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
                    <span className="min-w-0 break-words">{t(`paperCheck.accept.${name}`, { phone: context.storedPhone ?? "" })}</span>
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
            {t(`paperCheck.accept.nameHint.${wrongNameHint(context)}`)}
          </p>
        </div>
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
