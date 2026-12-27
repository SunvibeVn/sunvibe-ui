"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import { type ActivationRefusalOutcome, refuseActivation } from "../lib/activation-refusal-flow";
import type { EligibilityKey } from "../lib/reason-text";
import type { ActivationRefusalType } from "../types";

import { UnsureNotice } from "./unsure-notice";

type ActivationRefusalDialogProps = {
  agreementId: string;
  /** The number of the version awaiting activation that this dialog refuses. */
  versionNo: number;
  /** The data version the page read, sent back as `expectedDataVersion` (brokerage-agreement BR-5, S6-D4). */
  dataVersion: number;
  /** "Keep it", Esc or the backdrop, while no refusal runs: the form closes the dialog. */
  onClose: () => void;
  /** A 204: the page reads the agreement again. */
  onRefused: () => void;
  /** The version no longer awaits activation: the page says so and reads the agreement again. */
  onChanged: () => void;
  /** "Reload" after a change made meanwhile: the page reads the agreement again. */
  onReload: () => void;
  /** After an outcome nobody knows: reads the page again in place, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
};

/** What the last refusal left on screen. */
type RefusalState = { outcome: ActivationRefusalOutcome | UnsureOutcome | null; round: number };

const INITIAL: RefusalState = { outcome: null, round: 0 };

/**
 * The four reasons, in the order the dialog offers them, with no default choice (E05S6-P9 (f)); the last two compare the
 * record with the original and the owner's word on the call (E05-S11, S11-D7).
 */
const REASON_TYPES = [
  "DOCUMENT_DIFFERS",
  "SIGNER_NOT_OWNER",
  "RECORD_WRONG",
  "OWNER_DENIED",
] as const satisfies readonly ActivationRefusalType[];

const REFUSAL_TEXT = {
  notIndependent: "activation.errors.notIndependent",
  notFound: "activation.errors.notFound",
  concurrent: "activation.errors.concurrent",
} as const satisfies Record<string, EligibilityKey>;

/**
 * "Refuse activation" of the version awaiting activation (brokerage-agreement US-3 AC-3, S6-D4, S11-D7): one of four
 * reasons, picked by the manager, an optional private note (BR-17), then "Refuse" or "Keep it". It sends one request per click.
 * A note too long as sent, and the server's refusal of it, show on the field. A 204 hands back, so the page reads the
 * agreement again and the assigned Sale may open a new draft.
 */
export function ActivationRefusalDialog({
  agreementId,
  versionNo,
  dataVersion,
  onClose,
  onRefused,
  onChanged,
  onReload,
  onUnknown,
}: ActivationRefusalDialogProps) {
  const t = useTranslations("BrokerageAgreement");
  const noteId = useId();
  const choiceName = useId();
  const legendId = useId();
  const [reasonType, setReasonType] = useState<ActivationRefusalType | null>(null);
  const [note, setNote] = useState("");

  /** Set when "Refuse" is pressed, cleared when its action ends: a click meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  const [state, dispatch, pending] = useActionState(async (prev: RefusalState): Promise<RefusalState> => {
    const round = prev.round + 1;
    try {
      if (reasonType === null) return { outcome: null, round };
      const outcome = await rereadAfter(await refuseActivation(agreementId, { versionNo, reasonType, noteText: note, dataVersion }), onUnknown);
      if (outcome.kind === "recorded") onRefused();
      if (outcome.kind === "refused" && outcome.reason === "reload") onChanged();
      return { outcome, round };
    } catch {
      return { outcome: { kind: "failed" }, round };
    } finally {
      sending.current = false;
    }
  }, INITIAL);

  const unsure = useUnsureAnswer(state.outcome, onUnknown);

  const submit = () => {
    if (sending.current || state.outcome?.kind === "recorded" || reasonType === null || unsure.held) return;
    sending.current = true;
    dispatch();
  };

  // After a refusal its message takes the focus; else the note, whose error shows on its field.
  useEffect(() => {
    const { outcome } = state;
    if (state.round === 0 || outcome === null || outcome.kind === "recorded") return;
    if (messageRef.current !== null) messageRef.current.focus();
    else formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);

  const { outcome } = state;
  const busy = pending || outcome?.kind === "recorded";
  const close = () => {
    if (busy) return;
    // The page still shows what it read before the command: leaving the form reads it, so that nothing is sent on it.
    if (unsure.held) onReload();
    else onClose();
  };
  let noteError: string | undefined;
  if (outcome?.kind === "refused" && outcome.reason === "badNote") noteError = t("activation.refusal.errors.badNote");
  if (outcome?.kind === "refused" && outcome.reason === "noteTooLong") noteError = t("stop.fieldErrors.note");

  let message: ReactNode = null;
  if (
    outcome?.kind === "refused" &&
    (outcome.reason === "notIndependent" || outcome.reason === "notFound" || outcome.reason === "concurrent")
  ) {
    message = (
      <Alert tone="error">
        <p>{t(REFUSAL_TEXT[outcome.reason])}</p>
        {outcome.reason === "concurrent" && (
          <Button variant="secondary" className="mt-2 px-4 py-2" onClick={onReload}>
            {t("activation.reload")}
          </Button>
        )}
      </Alert>
    );
  } else if (outcome?.kind === "failed") {
    message = (
      <Alert tone="error">
        <p>{t("activation.refusal.errors.failed")}</p>
        {outcome.correlationId !== undefined && (
          <p className="mt-1 text-xs">{t("activation.supportCode", { code: outcome.correlationId })}</p>
        )}
      </Alert>
    );
  }

  return (
    <Dialog open onClose={close} title={t("activation.refusal.title", { number: versionNo })}>
      <form
        ref={formRef}
        action={submit}
        // The reason is controlled: the reset React makes after a form action would clear it on screen only.
        onReset={(event) => event.preventDefault()}
        noValidate
        className="space-y-4"
      >
        {message !== null && (
          <div ref={messageRef} tabIndex={-1} className="outline-none">
            {message}
          </div>
        )}
        <UnsureNotice ref={messageRef} answer={unsure} />
        <fieldset aria-labelledby={legendId} className="space-y-2">
          <legend id={legendId} className="text-sm font-medium text-slate-700">
            {t("activation.refusal.reason")}
          </legend>
          {REASON_TYPES.map((type) => (
            <label key={type} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name={choiceName}
                value={type}
                checked={reasonType === type}
                disabled={busy}
                onChange={() => setReasonType(type)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
              />
              <span>{t(`activation.refusal.${type}`)}</span>
            </label>
          ))}
        </fieldset>
        <FormField id={noteId} label={t("activation.refusal.note")} optional error={noteError}>
          <Textarea
            id={noteId}
            name="note"
            rows={3}
            value={note}
            invalid={noteError !== undefined}
            aria-describedby={describedBy(noteId, noteError)}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>
            {t("activation.refusal.keep")}
          </Button>
          <SubmitButton fullWidth={false} disabled={busy || reasonType === null || unsure.held}>
            {t("activation.refusal.submit")}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
