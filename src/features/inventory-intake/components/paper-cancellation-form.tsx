"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";

import { REASON_MAX, type TextProblem, textProblem } from "../lib/intake-text";
import type { SendPaperCheck } from "../lib/paper-check-flow";
import { cancellationBody } from "../lib/paper-check-form";
import { cancelPaperAcceptance } from "../services/landlord-api";
import type { PaperCheckContext } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { useErrorFocus } from "./use-error-focus";

type FormState = CommandState & { problem: TextProblem | null };

const INITIAL: FormState = { ...COMMAND_IDLE, problem: null };

/** The end of an acceptance that was tied to the wrong person (BR-28, 4.4). */
export function PaperCancellationForm({ context, send }: { context: PaperCheckContext; send: SendPaperCheck }) {
  const t = useTranslations("InventoryIntake");
  const { leadId, busy } = useIntake();
  const [basis, setBasis] = useState("");
  const titleId = useId();
  const basisId = useId();

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    const problem = textProblem(basis, REASON_MAX);
    if (problem !== null) return { ...COMMAND_IDLE, problem };
    const outcome = await send(() => cancelPaperAcceptance(leadId, cancellationBody(basis, context)), "paperCheck.cancelled");
    return { ...outcome, problem: null };
  }, INITIAL);
  useIntakeLock("paperCancellation", pending);
  const formRef = useErrorFocus(state);

  const refused = state.fields.includes("basis");
  const error = state.problem !== null ? t(`text.${state.problem}`) : refused ? t("paperCheck.accept.problems.basis") : undefined;

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={titleId} className="space-y-3">
      <h3 id={titleId} className="text-sm font-semibold text-slate-900">
        {t("paperCheck.cancel.title")}
      </h3>
      <p className="text-sm text-slate-700">{t("paperCheck.cancel.intro")}</p>
      {state.message !== null && !refused && <IntakeMessage value={state.message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl">
        <FormField id={basisId} label={t("paperCheck.cancel.basis")} required error={error} hint={t("paperCheck.accept.basisHint")}>
          <Textarea
            id={basisId}
            rows={3}
            autoComplete="off"
            spellCheck={false}
            maxLength={REASON_MAX * 2}
            value={basis}
            invalid={error !== undefined}
            aria-required
            aria-describedby={describedBy(basisId, error, true)}
            onChange={(event) => setBasis(event.target.value)}
          />
        </FormField>
      </fieldset>
      <Button type="submit" variant="secondary" pending={pending} disabled={busy}>
        {pending ? t("paperCheck.accept.saving") : t("paperCheck.cancel.submit")}
      </Button>
    </form>
  );
}
