"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { REASON_MAX } from "../lib/intake-text";
import type { SendPaperCheck } from "../lib/paper-check-flow";
import {
  EMPTY_REFUSAL,
  offeredReason,
  refusalBody,
  type RefusalProblems,
  refusalProblems,
  refusalReasons,
  type RefusalValues,
} from "../lib/paper-check-form";
import { refusePaper } from "../services/landlord-api";
import type { PaperCheckContext, RefusalLeadSender } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { useErrorFocus } from "./use-error-focus";

const SENDERS: readonly RefusalLeadSender[] = ["LANDLORD", "OTHER_NOT_STAFF", "STAFF", "NOT_ASKED"];
const FIELDS = ["reason", "leadSentBy", "basis"];

type FormState = CommandState & { problems: RefusalProblems };

const INITIAL: FormState = { ...COMMAND_IDLE, problems: {} };

/** A refusal with its reason (BR-28, 4.4). The Sale reads the reason and never the note. */
export function PaperRefusalForm({ context, send }: { context: PaperCheckContext; send: SendPaperCheck }) {
  const t = useTranslations("InventoryIntake");
  const { leadId, busy } = useIntake();
  const [values, setValues] = useState<RefusalValues>(EMPTY_REFUSAL);
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    const problems = refusalProblems(values, context);
    if (Object.keys(problems).length > 0) return { ...COMMAND_IDLE, problems };
    const outcome = await send(() => refusePaper(leadId, refusalBody(values, context)), "paperCheck.refused");
    return { ...outcome, problems: {} };
  }, INITIAL);
  useIntakeLock("paperRefusal", pending);
  const formRef = useErrorFocus(state);

  const patch = (change: Partial<RefusalValues>) => setValues((prev) => ({ ...prev, ...change }));
  const refused = (field: string) => state.fields.includes(field);
  const required = t("paperCheck.accept.problems.required");
  const reasonError = state.problems.reason !== undefined ? required : refused("reason") ? t("paperCheck.refuse.reasonChanged") : undefined;
  const senderError = state.problems.leadSentBy !== undefined || refused("leadSentBy") ? required : undefined;
  const basisError =
    state.problems.basis !== undefined ? t(`text.${state.problems.basis}`) : refused("basis") ? t("paperCheck.accept.problems.basis") : undefined;
  const message = FIELDS.some(refused) ? null : state.message;

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={id("title")} className="space-y-3 border-t border-slate-200 pt-4">
      <h3 id={id("title")} className="text-sm font-semibold text-slate-900">
        {t("paperCheck.refuse.title")}
      </h3>
      <p className="text-sm text-slate-700">{t("paperCheck.refuse.notReached")}</p>
      {message !== null && <IntakeMessage value={message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
        <FormField id={id("reason")} label={t("paperCheck.refuse.reason")} required error={reasonError} hint={t("paperCheck.refuse.reasonHint")}>
          <Select
            compact
            id={id("reason")}
            value={offeredReason(values.reason, context)}
            invalid={reasonError !== undefined}
            aria-required
            aria-describedby={describedBy(id("reason"), reasonError, true)}
            onChange={(event) => patch({ reason: event.target.value as RefusalValues["reason"] })}
          >
            <option value="">{t("paperCheck.refuse.reasonPlaceholder")}</option>
            {refusalReasons(context).map((reason) => (
              <option key={reason} value={reason}>
                {t(`paperCheck.refuse.reasons.${reason}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={id("leadSentBy")} label={t("paperCheck.accept.leadSentBy")} required error={senderError}>
          <Select
            compact
            id={id("leadSentBy")}
            value={values.leadSentBy}
            invalid={senderError !== undefined}
            aria-required
            aria-describedby={describedBy(id("leadSentBy"), senderError)}
            onChange={(event) => patch({ leadSentBy: event.target.value as RefusalValues["leadSentBy"] })}
          >
            <option value="">{t("paperCheck.accept.senderPlaceholder")}</option>
            {SENDERS.map((sender) => (
              <option key={sender} value={sender}>
                {t(`paperCheck.accept.${sender}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={id("basis")} label={t("paperCheck.refuse.basis")} required error={basisError} hint={t("paperCheck.accept.basisHint")}>
          <Textarea
            id={id("basis")}
            rows={3}
            autoComplete="off"
            maxLength={REASON_MAX * 2}
            value={values.basis}
            invalid={basisError !== undefined}
            aria-required
            aria-describedby={describedBy(id("basis"), basisError, true)}
            onChange={(event) => patch({ basis: event.target.value })}
          />
        </FormField>
      </fieldset>
      <p className="text-xs text-slate-500">{t("paperCheck.refuse.once")}</p>
      <Button type="submit" variant="secondary" pending={pending} disabled={busy}>
        {pending ? t("paperCheck.accept.saving") : t("paperCheck.refuse.submit")}
      </Button>
    </form>
  );
}
