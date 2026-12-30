"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";

import { cleanText, REASON_MAX, type TextProblem, textProblem } from "../lib/intake-text";
import type { SendLandlordCheck } from "../lib/paper-check-flow";
import { restoreLeadPhone } from "../services/landlord-api";
import type { PaperCheckContext } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { useErrorFocus } from "./use-error-focus";

type FormState = CommandState & { problem: TextProblem | null };

const INITIAL: FormState = { ...COMMAND_IDLE, problem: null };

/** The lead's own phone went with a release of the landlord's number, and it is the lead's after all (E-18, 4.6). */
export function PaperDroppedNumberForm({ context, send }: { context: PaperCheckContext; send: SendLandlordCheck }) {
  const t = useTranslations("InventoryIntake");
  const { leadId, busy } = useIntake();
  const [basis, setBasis] = useState("");
  const titleId = useId();
  const basisId = useId();

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    const problem = textProblem(basis, REASON_MAX);
    if (problem !== null) return { ...COMMAND_IDLE, problem };
    const { proofId = "", landlordVersion = 0 } = context;
    const outcome = await send(() => restoreLeadPhone(leadId, { proofId, landlordVersion, basis: cleanText(basis) }), {
      done: "droppedNumber.stored",
      words: { "errors.check-not-allowed-paper": "droppedNumber.notAllowed" },
    });
    return { ...outcome, problem: null };
  }, INITIAL);
  useIntakeLock("paperDroppedNumber", pending);
  const formRef = useErrorFocus(state);

  const refused = state.fields.includes("basis");
  const error = state.problem !== null ? t(`text.${state.problem}`) : refused ? t("paperCheck.accept.problems.basis") : undefined;

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={titleId} className="space-y-3">
      <h3 id={titleId} className="text-sm font-semibold text-slate-900">
        {t("droppedNumber.title")}
      </h3>
      <p className="text-sm text-slate-700">{t("droppedNumber.intro")}</p>
      {context.recheckDue === true && <p className="text-sm text-slate-700">{t("droppedNumber.stillDue")}</p>}
      {state.message !== null && !refused && <IntakeMessage value={state.message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl">
        <FormField id={basisId} label={t("droppedNumber.basis")} required error={error} hint={t("paperCheck.accept.basisHint")}>
          <Textarea
            id={basisId}
            rows={3}
            autoComplete="off"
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
        {pending ? t("paperCheck.accept.saving") : t("droppedNumber.submit")}
      </Button>
    </form>
  );
}
