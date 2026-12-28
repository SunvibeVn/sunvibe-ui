"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import { PHOTO_CONSENT_WITHDRAWAL_TYPES, photoConsentTypeChoiceText } from "../lib/photo-consent-text";
import { sendPhotoConsentWithdrawal } from "../lib/photo-consent-withdrawal-flow";
import {
  initialPhotoConsentWithdrawal,
  photoConsentWithdrawalBody,
  photoConsentWithdrawalErrors,
  type PhotoConsentWithdrawalField,
  photoConsentWithdrawalServerErrors,
  type PhotoConsentWithdrawalValues,
} from "../lib/photo-consent-withdrawal-form";
import type { EligibilityKey } from "../lib/reason-text";
import { channelChoiceText, WITHDRAWAL_CHANNELS } from "../lib/stop-text";
import type { StopOutcome } from "../lib/suspension-flow";
import { EARLIEST_REPORTED_ON, vietnamToday } from "../lib/termination-form";
import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import { StopOutcomeNotice } from "./stop-outcome-notice";
import { UnsureNotice } from "./unsure-notice";

type PhotoConsentWithdrawalDialogProps = {
  agreementId: string;
  /** "Cancel", Esc or the backdrop, while no request runs: the section closes the dialog. */
  onClose: () => void;
  /** A 204: the section closes the dialog and the page reads the agreement again. */
  onDone: () => void;
  /** A 403 or another 409: the section closes the dialog, the page reads again and shows the code's sentence. */
  onChanged: (code: string) => void;
  /** "Reload" after a change made at the same time: the page reads the agreement again. */
  onReload: () => void;
  /** After an outcome nobody knows: reads the page again in place, looking for the record sent; whether it could (SV-523). */
  onUnknown: (sent: BrokerageAgreementPhotoConsentWithdrawalRequest) => Promise<boolean>;
};

type WithdrawalState = {
  errors: Partial<Record<PhotoConsentWithdrawalField, EligibilityKey>>;
  outcome: StopOutcome | UnsureOutcome | null;
  round: number;
};

const INITIAL: WithdrawalState = { errors: {}, outcome: null, round: 0 };

/**
 * "Record a photo withdrawal" (brokerage-agreement US-7 AC-1, BR-9, S9b-D13): what the owner withdraws, none chosen, the
 * date they said it (today in Vietnam at first and at most), how, and who reported it. Every value but the choice is private
 * (BR-17). The browser checks the fields before any request; one request per click, with no data version (S9b-D6). The
 * record cannot be undone and a second one would be stored (S9b-D15): after an outcome nobody knows the page is read again,
 * and the dialog goes when the record it sent is there; closed while the page could not be read, it leaves no page to record on.
 */
export function PhotoConsentWithdrawalDialog({
  agreementId,
  onClose,
  onDone,
  onChanged,
  onReload,
  onUnknown,
}: PhotoConsentWithdrawalDialogProps) {
  const t = useTranslations("BrokerageAgreement");
  const baseId = useId();
  const idOf = (name: string) => `${baseId}-${name}`;
  // Today in Vietnam, read once when the dialog opens: the date's first value and its latest (input help only).
  const [today] = useState(() => vietnamToday(new Date()));
  const [values, setValues] = useState<PhotoConsentWithdrawalValues>(() => initialPhotoConsentWithdrawal(today));

  /** Set when the form is submitted, cleared when its action ends: a click meanwhile is not even queued. */
  const sending = useRef(false);
  /**
   * The read that looks for the record sent last. "Reload" asks for the same one: it compares with the page as it was when
   * the record was sent, whatever was typed or read since.
   */
  const lookForSent = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  const [state, dispatch, pending] = useActionState(async (prev: WithdrawalState): Promise<WithdrawalState> => {
    const round = prev.round + 1;
    try {
      const errors = photoConsentWithdrawalErrors(values, today);
      const { type, channel } = values;
      if (type === "" || channel === "" || Object.keys(errors).length > 0) return { errors, outcome: null, round };
      const body = photoConsentWithdrawalBody({ ...values, type, channel });
      lookForSent.current = () => onUnknown(body);
      const outcome = await rereadAfter(await sendPhotoConsentWithdrawal(agreementId, body), lookForSent.current);
      if (outcome.kind === "done") onDone();
      if (outcome.kind === "changed") onChanged(outcome.code);
      return { errors: {}, outcome, round };
    } finally {
      sending.current = false;
    }
  }, INITIAL);

  const { errors, outcome } = state;
  const handedBack = outcome?.kind === "done" || outcome?.kind === "changed";
  const busy = pending || handedBack;
  const unsure = useUnsureAnswer(outcome, () => lookForSent.current());
  const server = outcome?.kind === "fields" ? photoConsentWithdrawalServerErrors(outcome.fields) : { errors: {}, other: false };

  const submit = () => {
    if (sending.current || handedBack || unsure.held) return;
    sending.current = true;
    dispatch();
  };

  // After an answer its message takes the focus; else the first field in error (a radio of the type carries
  // `data-invalid`, since a radio takes no `aria-invalid`).
  useEffect(() => {
    if (state.round === 0) return;
    if (messageRef.current !== null) messageRef.current.focus();
    else formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus();
  }, [state]);

  const close = () => {
    if (busy) return;
    // The page still shows what it read before the command: leaving the form reads it, so that nothing is sent on it.
    if (unsure.held) onReload();
    else onClose();
  };
  const errorOf = (field: PhotoConsentWithdrawalField): string | undefined => {
    const key = errors[field] ?? server.errors[field];
    return key === undefined ? undefined : t(key);
  };
  const set = (patch: Partial<PhotoConsentWithdrawalValues>) => setValues((current) => ({ ...current, ...patch }));

  const typeError = errorOf("type");
  const reportedOnError = errorOf("reportedOn");
  const channelError = errorOf("channel");
  const sourceError = errorOf("source");
  const legendId = idOf("type");
  const typeErrorId = idOf("type-error");
  const noteId = idOf("scope-note");
  const dateErrorId = describedBy(idOf("reportedOn"), reportedOnError);

  return (
    <Dialog open onClose={close} title={t("photoConsent.dialog.title")}>
      <form
        ref={formRef}
        action={submit}
        // The type is controlled: the reset React makes after a form action would clear it on screen only.
        onReset={(event) => event.preventDefault()}
        noValidate
        className="space-y-4"
      >
        <StopOutcomeNotice ref={messageRef} outcome={outcome} otherFields={server.other} onReload={onReload} />
        <UnsureNotice ref={messageRef} answer={unsure} />
        <fieldset aria-labelledby={legendId} className="space-y-2">
          <legend id={legendId} className="text-sm font-medium text-slate-700">
            {t("photoConsent.dialog.type")}
          </legend>
          {PHOTO_CONSENT_WITHDRAWAL_TYPES.map((code) => (
            <label key={code} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name={idOf("type-choice")}
                value={code}
                checked={values.type === code}
                disabled={busy}
                data-invalid={typeError !== undefined || undefined}
                aria-describedby={typeError === undefined ? undefined : typeErrorId}
                onChange={() => set({ type: code })}
                className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
              />
              <span>{t(photoConsentTypeChoiceText(code))}</span>
            </label>
          ))}
          {typeError !== undefined && (
            <p id={typeErrorId} className="text-sm text-rose-600">
              {typeError}
            </p>
          )}
        </fieldset>
        <div className="space-y-1.5">
          <FormField id={idOf("reportedOn")} label={t("stop.terminateDialog.reportedOn")} error={reportedOnError}>
            <Input
              id={idOf("reportedOn")}
              name="reportedOn"
              type="date"
              min={EARLIEST_REPORTED_ON}
              max={today}
              value={values.reportedOn}
              disabled={busy}
              invalid={reportedOnError !== undefined}
              aria-describedby={dateErrorId === undefined ? noteId : `${dateErrorId} ${noteId}`}
              onChange={(event) => set({ reportedOn: event.target.value })}
            />
          </FormField>
          {/* Not the field's hint, which an error replaces: that the record cannot be undone stays on screen. */}
          <p id={noteId} className="text-sm text-slate-600">
            {t("photoConsent.dialog.scopeNote")}
          </p>
        </div>
        <FormField id={idOf("channel")} label={t("stop.terminateDialog.channel")} error={channelError}>
          <Select
            id={idOf("channel")}
            name="channel"
            value={values.channel}
            disabled={busy}
            invalid={channelError !== undefined}
            aria-describedby={describedBy(idOf("channel"), channelError)}
            onChange={(event) => set({ channel: WITHDRAWAL_CHANNELS.find((code) => code === event.target.value) ?? "" })}
          >
            <option value="">{t("stop.terminateDialog.chooseChannel")}</option>
            {WITHDRAWAL_CHANNELS.map((code) => (
              <option key={code} value={code}>
                {t(channelChoiceText(code))}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={idOf("source")} label={t("photoConsent.dialog.source")} error={sourceError}>
          <Textarea
            id={idOf("source")}
            name="source"
            rows={3}
            value={values.source}
            disabled={busy}
            invalid={sourceError !== undefined}
            aria-describedby={describedBy(idOf("source"), sourceError)}
            onChange={(event) => set({ source: event.target.value })}
          />
        </FormField>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>
            {t("photoConsent.dialog.cancel")}
          </Button>
          <SubmitButton fullWidth={false} disabled={busy || unsure.held}>
            {t("photoConsent.dialog.submit")}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
