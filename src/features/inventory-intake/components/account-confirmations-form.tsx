"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/format/vietnam-time";

import { REASON_MAX } from "../lib/intake-text";
import type { IntakeKey } from "../lib/labels";
import {
  offeredAnswers,
  offeredSenders,
  oldConfirmationsBody,
  oldConfirmationsMissing,
  type OldConfirmationsPart,
  oldConfirmationsProblems,
  type OldConfirmationsProblems,
  type OldConfirmationsValues,
  withAnswer,
  withCall,
} from "../lib/old-confirmations-form";
import type { SendLandlordCheck } from "../lib/paper-check-flow";
import { answerOldConfirmations } from "../services/landlord-api";
import type { PaperCheckContext, RefusalLeadSender } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { PaperCallSection } from "./paper-call-section";
import { useErrorFocus } from "./use-error-focus";

type AccountConfirmationsFormProps = {
  context: PaperCheckContext;
  values: OldConfirmationsValues;
  onChange(values: OldConfirmationsValues): void;
  /** The answer is stored: nothing typed about it is kept. */
  onStored(): void;
  send: SendLandlordCheck;
};

/** `answer`: the one that the problems and the refused fields are about. */
type FormState = CommandState & { problems: OldConfirmationsProblems; answer: OldConfirmationsValues["answer"] };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {}, answer: "" };
const ACCOUNTS = ["LANDLORD", "SOMEBODY_ELSE", "NOT_KNOWN"] as const;
const CALL_WORDS = { landlordPhone: "paperCheck.accept.LANDLORD_PHONE" } as const;
const CALL_FIELDS = ["method", "contactedAt", "numbersUsed"];
const FIELDS = ["confirmedBy", "leadSentBy", "basis"];

/** The words must not say that somebody tried, or whose account it is. */
const REFUSALS: Partial<Record<IntakeKey, IntakeKey>> = {
  "errors.state": "accountConfirmations.failed.state",
  "errors.path-closed": "accountConfirmations.failed.path",
  "errors.stale": "accountConfirmations.failed.changed",
  "errors.retry": "accountConfirmations.failed.unsure",
  "errors.check-not-allowed-paper": "accountConfirmations.failed.notAllowed",
  "errors.check-incomplete": "accountConfirmations.failed.incomplete",
  "errors.check-unanswered": "accountConfirmations.failed.noAnswer",
};

/** Fields that the server refuses for something that this page has not read yet. */
const MOVED = ["method", "numbersUsed", "questionVersion"];

const OWN_PARTS: ReadonlySet<OldConfirmationsPart> = new Set(["answer", "confirmedBy", "number"]);

/** One answer for all accounts that once confirmed the lead (PL-49). The panel holds the values, as for an acceptance. */
export function AccountConfirmationsForm({ context, values, onChange, onStored, send }: AccountConfirmationsFormProps) {
  const t = useTranslations("InventoryIntake");
  const { leadId, busy, notify } = useIntake();
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;
  const { answer } = values;
  const doubt = answer === "IN_DOUBT";
  const spoke = answer !== "" && !doubt;
  const missing = oldConfirmationsMissing(values, context);

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    if (missing.length > 0) return INITIAL;
    const problems = oldConfirmationsProblems(values, context, Date.now());
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems, answer };
    const outcome = await send(() => answerOldConfirmations(leadId, oldConfirmationsBody(values, context)), {
      done: "accountConfirmations.stored",
      gone: "accountConfirmations.failed.gone",
      words: REFUSALS,
      rereadsAt: MOVED,
      onStored,
    });
    // The read takes this form away, so the page says that nothing was stored.
    if (outcome.fields.includes("questionVersion")) notify({ key: "accountConfirmations.failed.questions" });
    return { ...outcome, problems: {}, answer };
  }, INITIAL);
  useIntakeLock("accountConfirmations", pending);
  const formRef = useErrorFocus(state);

  // What was wrong with one answer is not said of another.
  const same = state.answer === answer;
  const problems = same ? state.problems : {};
  const refused = (field: string) => same && state.fields.includes(field);
  const callAfter = answer === "AGREED" && context.accountConfirmations?.callAfter ? formatDateTime(context.accountConfirmations.callAfter) : null;
  const refusedTime = callAfter === null ? t("accountConfirmations.problems.time") : t("accountConfirmations.problems.timeAfter", { time: callAfter });
  const timeProblem = () => {
    const problem = problems.contactedAt;
    if (problem === undefined) return refused("contactedAt") ? refusedTime : undefined;
    return problem === "tooOld" ? t("accountConfirmations.problems.tooOld") : t(`paperCheck.accept.problems.${problem}`, { time: callAfter ?? "" });
  };
  const required = t("paperCheck.accept.problems.required");
  const accountError = refused("confirmedBy") ? required : undefined;
  const senderError = refused("leadSentBy") ? required : undefined;
  const basisError = problems.basis !== undefined ? t(`text.${problems.basis}`) : refused("basis") ? t("paperCheck.accept.problems.basis") : undefined;
  const atAControl = FIELDS.some(refused) || (spoke && CALL_FIELDS.some(refused));
  // A read can take the answer back that was refused: what was wrong then stands above.
  const message = atAControl || (!same && answer !== "") ? null : state.message;

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={id("title")} className="space-y-3">
      <h4 id={id("title")} className="text-sm font-semibold text-slate-900">
        {t("accountConfirmations.formTitle")}
      </h4>
      {message !== null && <IntakeMessage value={message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
        <fieldset className="space-y-1.5">
          <legend className="text-small font-medium text-ink">
            {t("accountConfirmations.answer")}
            <span aria-hidden="true" className="ml-0.5 text-error">
              *
            </span>
          </legend>
          {offeredAnswers(context).map((offered) => (
            <label key={offered} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name={id("answer")}
                className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
                checked={answer === offered}
                onChange={() => onChange(withAnswer(values, offered))}
              />
              <span className="min-w-0 break-words">{t(`accountConfirmations.${offered}`)}</span>
            </label>
          ))}
        </fieldset>
        {doubt && <p className="text-sm text-slate-700">{t("accountConfirmations.doubtHint")}</p>}
        {answer !== "" && (
          <FormField id={id("confirmedBy")} label={t("accountConfirmations.confirmedBy")} required error={accountError}>
            <Select
              compact
              id={id("confirmedBy")}
              value={values.confirmedBy}
              invalid={accountError !== undefined}
              aria-required
              aria-describedby={describedBy(id("confirmedBy"), accountError)}
              onChange={(event) => onChange({ ...values, confirmedBy: event.target.value as OldConfirmationsValues["confirmedBy"] })}
            >
              <option value="">{t("paperCheck.accept.choose")}</option>
              {ACCOUNTS.map((account) => (
                <option key={account} value={account}>
                  {t(`accountConfirmations.${account}`)}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        {spoke && (
          <PaperCallSection
            context={context}
            values={values}
            onChange={(change) => onChange(withCall(values, change, context))}
            errors={{
              method: values.method === "CALL" && (problems.method !== undefined || refused("method")) ? t("accountConfirmations.problems.meeting") : undefined,
              contactedAt: timeProblem(),
              leadSentBy: senderError,
              numbersUsed: refused("numbersUsed") ? t(`accountConfirmations.problems.${answer === "AGREED" ? "numberOfAYes" : "number"}`) : undefined,
            }}
            words={CALL_WORDS}
            senders={offeredSenders(answer)}
            anyNumber={answer === "NOT_AGREED"}
          />
        )}
        {doubt && (
          <FormField id={id("leadSentBy")} label={t("paperCheck.accept.leadSentBy")} required error={senderError}>
            <Select
              compact
              id={id("leadSentBy")}
              value={values.leadSentBy}
              invalid={senderError !== undefined}
              aria-required
              aria-describedby={describedBy(id("leadSentBy"), senderError)}
              onChange={(event) => onChange({ ...values, leadSentBy: event.target.value as RefusalLeadSender | "" })}
            >
              <option value="">{t("paperCheck.accept.senderPlaceholder")}</option>
              {offeredSenders(answer).map((sender) => (
                <option key={sender} value={sender}>
                  {t(`paperCheck.accept.${sender}`)}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        {answer !== "" && (
          <FormField id={id("basis")} label={t("paperCheck.accept.basis")} required error={basisError} hint={t("accountConfirmations.basisHint")}>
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
            parts: missing.map((part) => t((OWN_PARTS.has(part) ? `accountConfirmations.parts.${part}` : `paperCheck.accept.parts.${part}`) as IntakeKey)).join(", "),
          })}
      </p>
      <Button type="submit" pending={pending} disabled={busy || missing.length > 0} aria-describedby={missing.length > 0 ? id("missing") : undefined}>
        {pending ? t("paperCheck.accept.saving") : t("accountConfirmations.submit")}
      </Button>
    </form>
  );
}
