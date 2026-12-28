"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import type { StopOutcome } from "../lib/pause-flow";
import { EMPTY_REINSTATEMENT, type ReinstatementValues } from "../lib/reinstatement-form";
import { runReinstatement } from "../lib/reinstatement-flow";
import { reviewPath } from "../lib/review-queue-model";
import type { ListingKey } from "../lib/revision-text";
import { noteCount } from "../lib/stop-form";
import { stopErrorKey } from "../lib/stop-text";
import { reinstatementSchema } from "../schemas/reinstatement.schema";
import { reinstateListing } from "../services/stop-api";

import { UnsureNotice } from "./unsure-notice";
import { useFieldErrors } from "./use-field-errors";

/** An instant on the staff page, as the listing page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

const LINK_CLASS =
  "inline-flex text-sm font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/** What one press of "Reinstate" hands its action: the request's input and where its answer goes. */
type Press = {
  input: { listingId: string; values: ReinstatementValues; dataVersion: number };
  onDone: (outcome: StopOutcome) => void;
  onUnknown: () => Promise<boolean>;
};

const FAILED: StopOutcome = { kind: "sentence", sentenceKey: "stops.answers.failed", reread: false, keepValues: true };

/**
 * "Reinstate" (listing-publish US-8 AC-4, E-14, spec section 6, E06S8-D12, D13): the takedown's reason, time and note,
 * the state the listing returns to, a link to the review page of the live revision and of the approved one for each
 * number the read gives (only a reviewer opens this dialog, and only a reviewer reads those pages), a required "Note",
 * "Reinstate" and "Cancel". A native form whose action checks the note before any request, then sends one request with
 * the data version on screen. A 403 `REVIEWER_NOT_INDEPENDENT` lists its reasons here; every answer but a field's
 * problem reaches the section (`onDone`); the note stays as typed on 409 `CONCURRENT_MODIFICATION`. When a re-read says
 * the viewer may no longer reinstate, the dialog stays with the reasons and the note, without "Reinstate" (SV-342). A busy
 * server and an outcome nobody knows stay in the dialog with the note, the second until the page was read (SV-523).
 */
export function ReinstatementDialog({
  listingId,
  dataVersion,
  takedown,
  mayReinstate,
  notEligibleKeys,
  liveRevisionNo,
  approvedRevisionNo,
  held = false,
  open,
  onClose,
  onDone,
  onUnknown,
}: {
  listingId: string;
  dataVersion: number;
  /** The open takedown as the section's model reads it. */
  takedown: { reasonKey: ListingKey; note: string; takenDownAt: string; returnKey: ListingKey };
  /** The last read's hint, and its reasons when the viewer may not. */
  mayReinstate: boolean;
  notEligibleKeys: readonly ListingKey[];
  liveRevisionNo: number | null;
  approvedRevisionNo: number | null;
  /** The section reads again: the data version may be old, so "Reinstate" waits. */
  held?: boolean;
  open: boolean;
  onClose: () => void;
  onDone: (outcome: StopOutcome) => void;
  /** After an outcome nobody knows: the page reads again, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
}) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const noteId = `${useId()}-note`;
  const [values, setValues] = useState<ReinstatementValues>(EMPTY_REINSTATEMENT);
  /** The data version of the last send: another one after an outcome nobody knows is somebody else's change. */
  const [sentVersion, setSentVersion] = useState(dataVersion);
  /** Set when "Reinstate" is pressed, cleared when its action ends: a press meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  const [outcome, dispatch, pending] = useActionState<StopOutcome | UnsureOutcome | null, Press>(async (_previous, press) => {
    try {
      const answer = await rereadAfter(await runReinstatement({ reinstate: reinstateListing }, press.input), press.onUnknown);
      if (answer.kind !== "fields" && answer.kind !== "silent" && answer.kind !== "busy" && answer.kind !== "unknown") press.onDone(answer);
      return answer;
    } catch {
      return FAILED;
    } finally {
      sending.current = false;
    }
  }, null);

  const unsure = useUnsureAnswer(outcome, onUnknown);
  const fields = useFieldErrors(reinstatementSchema, values, outcome?.kind === "fields" ? outcome.fieldErrors : undefined);

  // An answer's sentence takes the focus, else the field in error, so a screen reader hears it.
  useEffect(() => {
    if (outcome?.kind === "fields") formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    else if (outcome !== null) messageRef.current?.focus();
  }, [outcome]);

  // "Reinstate" goes with the right: the focus it had moves to the reasons, never the focus of someone in the note.
  useEffect(() => {
    if (!mayReinstate && (document.activeElement === null || document.activeElement === document.body)) messageRef.current?.focus();
  }, [mayReinstate]);

  // The values and the data version travel with the press (see stop-reason-dialog.tsx).
  const submit = () => {
    if (sending.current || !mayReinstate || unsure.held) return;
    sending.current = true;
    setSentVersion(dataVersion);
    dispatch({ input: { listingId, values, dataVersion }, onDone, onUnknown });
  };
  const close = () => {
    if (!pending) onClose();
  };
  const noteCode = fields.errorFor("note");
  const noteError = noteCode === undefined ? undefined : t(stopErrorKey(noteCode));

  // The answer of the last send; without the right, the reasons why not take the place of "send it again".
  let message: { tone: "error" | "info"; key: ListingKey; reasonKeys: readonly ListingKey[] } | null = null;
  if (outcome?.kind === "notIndependent") message = { tone: "error", key: "stops.answers.notIndependent", reasonKeys: outcome.reasonKeys };
  else if (!mayReinstate && notEligibleKeys.length > 0) message = { tone: "info", key: "stops.notEligible", reasonKeys: notEligibleKeys };
  else if (outcome?.kind === "sentence") message = { tone: "error", key: outcome.sentenceKey, reasonKeys: [] };

  return (
    <Dialog open={open} onClose={close} title={t("stops.dialog.reinstateTitle")} closeLabel={t("stops.actions.close")}>
      <form ref={formRef} action={submit} onReset={(event) => event.preventDefault()} noValidate className="min-w-0 space-y-4">
        {message !== null && (
          <div ref={messageRef} tabIndex={-1} className="focus:outline-none">
            <Alert tone={message.tone}>
              <p>{t(message.key)}</p>
              {message.reasonKeys.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {message.reasonKeys.map((key, index) => (
                    <li key={`${index}:${key}`}>{t(key)}</li>
                  ))}
                </ul>
              )}
            </Alert>
          </div>
        )}
        {message === null && <UnsureNotice ref={messageRef} answer={unsure} changedKey={dataVersion === sentVersion ? null : "stops.answers.concurrent"} />}
        <div className="space-y-2 text-sm text-slate-700">
          <p className="font-medium text-slate-900">
            {t("stops.takenDownSince", { time: format.dateTime(new Date(takedown.takenDownAt), TIME_FORMAT), reason: t(takedown.reasonKey) })}
          </p>
          <dl>
            <dt className="text-slate-500">{t("stops.note")}</dt>
            <dd className="whitespace-pre-wrap break-words">{takedown.note}</dd>
          </dl>
          <p>{t(takedown.returnKey)}</p>
          {(liveRevisionNo !== null || approvedRevisionNo !== null) && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {liveRevisionNo !== null && (
                <Link href={reviewPath(listingId, liveRevisionNo)} prefetch={false} className={LINK_CLASS}>
                  {t("stops.dialog.openLive")}
                </Link>
              )}
              {approvedRevisionNo !== null && (
                <Link href={reviewPath(listingId, approvedRevisionNo)} prefetch={false} className={LINK_CLASS}>
                  {t("stops.dialog.openApproved")}
                </Link>
              )}
            </div>
          )}
        </div>
        <FormField id={noteId} label={t("stops.dialog.note")} error={noteError} hint={t("stops.dialog.noteCount", { count: noteCount(values.note) })}>
          <Textarea
            id={noteId}
            rows={4}
            value={values.note}
            disabled={pending}
            invalid={noteError !== undefined}
            aria-describedby={describedBy(noteId, noteError, true)}
            onChange={(event) => {
              fields.changed("note");
              setValues({ note: event.target.value });
            }}
            onBlur={() => fields.onBlur("note")}
          />
        </FormField>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" className="px-4 py-2" disabled={pending} onClick={close}>
            {t("stops.actions.cancel")}
          </Button>
          {mayReinstate && (
            <SubmitButton fullWidth={false} disabled={pending || held || unsure.held}>
              {t("stops.actions.reinstate")}
            </SubmitButton>
          )}
        </div>
      </form>
    </Dialog>
  );
}
