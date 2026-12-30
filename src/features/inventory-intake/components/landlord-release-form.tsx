"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";

import { REASON_MAX, type TextProblem, textProblem } from "../lib/intake-text";
import { deadEndOf, releaseBody } from "../lib/landlord-contact-form";
import type { IntakeLandlord, LandlordCheckLeft, LandlordReleaseInput } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake, useIntakeLock } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { LandlordPauseNotice } from "./landlord-pause-notice";
import { useErrorFocus } from "./use-error-focus";

type LandlordReleaseFormProps = {
  landlord: IntakeLandlord;
  left: LandlordCheckLeft;
  basis: string;
  onChange(basis: string): void;
  confirmed: boolean;
  onConfirm(confirmed: boolean): void;
  send(input: LandlordReleaseInput): Promise<CommandState>;
};

type FormState = CommandState & { problem: TextProblem | null };

const INITIAL: FormState = { ...COMMAND_IDLE, problem: null };

/** The number is somebody else's now, or never was the landlord's (E-18, E-31): it goes, and another landlord may have it. */
export function LandlordReleaseForm({ landlord, left, basis, onChange, confirmed, onConfirm, send }: LandlordReleaseFormProps) {
  const t = useTranslations("InventoryIntake");
  const { busy } = useIntake();
  const titleId = useId();
  const basisId = useId();
  const open = deadEndOf(left) === null || confirmed;

  const [state, dispatch, pending] = useActionState(async (): Promise<FormState> => {
    if (!open) return INITIAL;
    const problem = textProblem(basis, REASON_MAX);
    if (problem !== null) return { ...COMMAND_IDLE, problem };
    return { ...(await send(releaseBody(basis, landlord, confirmed))), problem: null };
  }, INITIAL);
  useIntakeLock("landlordRelease", pending);
  const formRef = useErrorFocus(state);

  const refused = state.fields.includes("basis");
  const error = state.problem !== null ? t(`text.${state.problem}`) : refused ? t("paperCheck.accept.problems.basis") : undefined;

  return (
    <form ref={formRef} action={dispatch} noValidate aria-labelledby={titleId} className="space-y-3 border-t border-slate-200 pt-3">
      <h3 id={titleId} className="text-sm font-semibold text-slate-900">
        {t("contact.release.title")}
      </h3>
      <p className="text-sm text-slate-700">{t("contact.release.intro")}</p>
      {state.message !== null && !refused && <IntakeMessage value={state.message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl">
        <FormField id={basisId} label={t("contact.release.basis")} required error={error} hint={t("paperCheck.accept.basisHint")}>
          <Textarea
            id={basisId}
            rows={3}
            autoComplete="off"
            maxLength={REASON_MAX * 2}
            value={basis}
            invalid={error !== undefined}
            aria-required
            aria-describedby={describedBy(basisId, error, true)}
            onChange={(event) => onChange(event.target.value)}
          />
        </FormField>
      </fieldset>
      <LandlordPauseNotice homes={landlord.managed?.affectedProperties ?? 0} left={left} confirmed={confirmed} onConfirm={onConfirm} disabled={pending} />
      <Button type="submit" variant="secondary" pending={pending} disabled={busy || !open}>
        {pending ? t("contact.saving") : t("contact.release.submit")}
      </Button>
    </form>
  );
}
