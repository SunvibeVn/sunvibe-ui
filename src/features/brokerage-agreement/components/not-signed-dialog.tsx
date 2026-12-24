"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";

import { type NotSignedOutcome, submitNotSigned } from "../lib/not-signed-flow";
import type { EligibilityKey } from "../lib/reason-text";

type NotSignedDialogProps = {
  agreementId: string;
  /** The number of the version locked for signing that the owner did not sign. */
  versionNo: number;
  /** The data version the page read, sent back as `expectedDataVersion` (brokerage-agreement BR-5, S11-D5). */
  dataVersion: number;
  /** "Keep it", Esc or the backdrop, while no record runs: the section closes the dialog. */
  onClose: () => void;
  /** A 204: the page reads the agreement again. */
  onRecorded: () => void;
  /** "Reload" after a change made meanwhile: the page reads the agreement again. */
  onReload: () => void;
};

/** What one press sends: the values of the render on screen, and where a 204 goes. */
type Press = {
  input: { agreementId: string; versionNo: number; dataVersion: number; reasonText: string };
  onRecorded: () => void;
};

/** What the last record left on screen. */
type NotSignedState = { outcome: NotSignedOutcome | null; round: number };

const INITIAL: NotSignedState = { outcome: null, round: 0 };

const REFUSAL_TEXT = {
  reload: "notSigned.errors.changed",
  notAssignee: "notSigned.errors.notAssignee",
  notFound: "notSigned.errors.notFound",
} as const satisfies Record<string, EligibilityKey>;

/**
 * "Owner did not sign" (brokerage-agreement US-2 AC-3, S11-D5): what recording does, an optional private reason (BR-17),
 * then "Record" or "Keep it". It sends one request per click: a click while it runs sends nothing, and "Keep it" is
 * disabled meanwhile. A reason too long as sent, and the server's refusal of it, show on the field. Every other refusal
 * stays in the dialog, read by its code (UF-8); a change made meanwhile offers "Reload". A 204 hands back, so the page
 * reads the agreement again and the assigned Sale may open a new draft.
 */
export function NotSignedDialog({ agreementId, versionNo, dataVersion, onClose, onRecorded, onReload }: NotSignedDialogProps) {
  const t = useTranslations("BrokerageAgreement");
  const reasonId = useId();
  const [reason, setReason] = useState("");

  /** Set when "Record" is pressed, cleared when its action ends: a click meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // The action reads nothing of a render: what it sends comes with the press (see `submit`).
  const [state, dispatch, pending] = useActionState(async (prev: NotSignedState, press: Press): Promise<NotSignedState> => {
    const round = prev.round + 1;
    try {
      const { agreementId: id, ...input } = press.input;
      const outcome = await submitNotSigned(id, input);
      if (outcome.kind === "recorded") press.onRecorded();
      return { outcome, round };
    } catch {
      return { outcome: { kind: "failed" }, round };
    } finally {
      sending.current = false;
    }
  }, INITIAL);

  // A press sends the values of the render on screen: `dispatch` runs the action React stored in a passive effect, which
  // a press right after a render would find old, while the form's `action` is the committed render's.
  const submit = () => {
    if (sending.current || state.outcome?.kind === "recorded") return;
    sending.current = true;
    dispatch({ input: { agreementId, versionNo, dataVersion, reasonText: reason }, onRecorded });
  };

  // After a refusal its message takes the focus; else the reason, whose error shows on its field.
  useEffect(() => {
    const { outcome } = state;
    if (state.round === 0 || outcome === null || outcome.kind === "recorded") return;
    if (messageRef.current !== null) messageRef.current.focus();
    else formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);

  const { outcome } = state;
  const busy = pending || outcome?.kind === "recorded";
  const close = () => {
    if (!busy) onClose();
  };
  let reasonError: string | undefined;
  if (outcome?.kind === "refused" && outcome.reason === "badReason") reasonError = t("notSigned.errors.badReason");
  if (outcome?.kind === "refused" && outcome.reason === "reasonTooLong") reasonError = t("stop.fieldErrors.note");

  let message: ReactNode = null;
  if (outcome?.kind === "refused" && outcome.reason !== "badReason" && outcome.reason !== "reasonTooLong") {
    message = (
      <Alert tone="error">
        <p>{t(REFUSAL_TEXT[outcome.reason])}</p>
        {outcome.reason === "reload" && (
          <Button variant="secondary" className="mt-2 px-4 py-2" onClick={onReload}>
            {t("notSigned.reload")}
          </Button>
        )}
      </Alert>
    );
  } else if (outcome?.kind === "failed") {
    message = (
      <Alert tone="error">
        <p>{t("notSigned.errors.failed")}</p>
        {outcome.correlationId !== undefined && (
          <p className="mt-1 text-xs">{t("notSigned.supportCode", { code: outcome.correlationId })}</p>
        )}
      </Alert>
    );
  }

  return (
    <Dialog open onClose={close} title={t("notSigned.title", { number: versionNo })}>
      <form
        ref={formRef}
        action={submit}
        // The reason is controlled: the reset React makes after a form action would clear it on screen.
        onReset={(event) => event.preventDefault()}
        noValidate
        className="space-y-4"
      >
        {message !== null && (
          <div ref={messageRef} tabIndex={-1} className="outline-none">
            {message}
          </div>
        )}
        <p className="text-slate-800">{t("notSigned.body", { number: versionNo })}</p>
        <FormField id={reasonId} label={t("notSigned.reason")} optional error={reasonError}>
          <Textarea
            id={reasonId}
            name="reason"
            rows={3}
            value={reason}
            invalid={reasonError !== undefined}
            aria-describedby={describedBy(reasonId, reasonError)}
            onChange={(event) => setReason(event.target.value)}
          />
        </FormField>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>
            {t("notSigned.keep")}
          </Button>
          <SubmitButton fullWidth={false} disabled={busy}>
            {t("notSigned.submit")}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
