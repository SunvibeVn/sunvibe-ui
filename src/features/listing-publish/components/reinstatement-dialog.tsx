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

import type { StopOutcome } from "../lib/pause-flow";
import { EMPTY_REINSTATEMENT, type ReinstatementValues } from "../lib/reinstatement-form";
import { runReinstatement } from "../lib/reinstatement-flow";
import { reviewPath } from "../lib/review-queue-model";
import type { ListingKey } from "../lib/revision-text";
import { noteCount } from "../lib/stop-form";
import { stopErrorKey } from "../lib/stop-text";
import { reinstatementSchema } from "../schemas/reinstatement.schema";
import { reinstateListing } from "../services/stop-api";

import { useFieldErrors } from "./use-field-errors";

/** An instant on the staff page, as the listing page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

const LINK_CLASS =
  "inline-flex text-sm font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/** What one press of "Reinstate" hands its action: the request's input and where its answer goes. */
type Press = { input: { listingId: string; values: ReinstatementValues; dataVersion: number }; onDone: (outcome: StopOutcome) => void };

const FAILED: StopOutcome = { kind: "sentence", sentenceKey: "stops.answers.failed", reread: false, keepValues: true };

/**
 * "Reinstate" (listing-publish US-8 AC-4, E-14, spec section 6, E06S8-D12, D13): the takedown's reason, time and note,
 * the state the listing returns to, a link to the review page of the live revision and of the approved one for each
 * number the read gives (only a reviewer opens this dialog, and only a reviewer reads those pages), a required "Note",
 * "Reinstate" and "Cancel". A native form whose action checks the note before any request, then sends one request with
 * the data version on screen. A 403 `REVIEWER_NOT_INDEPENDENT` lists its reasons here; every answer but a field's
 * problem reaches the section (`onDone`); the note stays as typed on 409 `CONCURRENT_MODIFICATION`.
 */
export function ReinstatementDialog({
  listingId,
  dataVersion,
  takedown,
  liveRevisionNo,
  approvedRevisionNo,
  held = false,
  open,
  onClose,
  onDone,
}: {
  listingId: string;
  dataVersion: number;
  /** The open takedown as the section's model reads it. */
  takedown: { reasonKey: ListingKey; note: string; takenDownAt: string; returnKey: ListingKey };
  liveRevisionNo: number | null;
  approvedRevisionNo: number | null;
  /** The section reads again: the data version may be old, so "Reinstate" waits. */
  held?: boolean;
  open: boolean;
  onClose: () => void;
  onDone: (outcome: StopOutcome) => void;
}) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const noteId = `${useId()}-note`;
  const [values, setValues] = useState<ReinstatementValues>(EMPTY_REINSTATEMENT);
  /** Set when "Reinstate" is pressed, cleared when its action ends: a press meanwhile is not even queued. */
  const sending = useRef(false);
  const messageRef = useRef<HTMLDivElement>(null);

  const [outcome, dispatch, pending] = useActionState<StopOutcome | null, Press>(async (_previous, press) => {
    try {
      const answer = await runReinstatement({ reinstate: reinstateListing }, press.input);
      if (answer.kind !== "fields" && answer.kind !== "silent") press.onDone(answer);
      return answer;
    } catch {
      return FAILED;
    } finally {
      sending.current = false;
    }
  }, null);

  const fields = useFieldErrors(reinstatementSchema, values, outcome?.kind === "fields" ? outcome.fieldErrors : undefined);

  useEffect(() => {
    if (outcome?.kind === "sentence" || outcome?.kind === "notIndependent") messageRef.current?.focus();
  }, [outcome]);

  // The values and the data version travel with the press (see stop-reason-dialog.tsx).
  const submit = () => {
    if (sending.current) return;
    sending.current = true;
    dispatch({ input: { listingId, values, dataVersion }, onDone });
  };
  const close = () => {
    if (!pending) onClose();
  };
  const noteCode = fields.errorFor("note");
  const noteError = noteCode === undefined ? undefined : t(stopErrorKey(noteCode));

  let message: ListingKey | null = null;
  if (outcome?.kind === "sentence") message = outcome.sentenceKey;
  if (outcome?.kind === "notIndependent") message = "stops.answers.notIndependent";

  return (
    <Dialog open={open} onClose={close} title={t("stops.dialog.reinstateTitle")} closeLabel={t("stops.actions.close")}>
      <form action={submit} onReset={(event) => event.preventDefault()} noValidate className="min-w-0 space-y-4">
        {message !== null && (
          <div ref={messageRef} tabIndex={-1} className="focus:outline-none">
            <Alert tone="error">
              <p>{t(message)}</p>
              {outcome?.kind === "notIndependent" && outcome.reasonKeys.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {outcome.reasonKeys.map((key, index) => (
                    <li key={`${index}:${key}`}>{t(key)}</li>
                  ))}
                </ul>
              )}
            </Alert>
          </div>
        )}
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
          <SubmitButton fullWidth={false} disabled={pending || held}>
            {t("stops.actions.reinstate")}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
