"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import type { z } from "zod";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import { runPause, type StopOutcome } from "../lib/pause-flow";
import type { ListingKey } from "../lib/revision-text";
import { EMPTY_STOP_REASON, noteCount, type StopReasonValues } from "../lib/stop-form";
import { pauseReasonKey, stopErrorKey, takedownReasonKey } from "../lib/stop-text";
import { runTakedown } from "../lib/takedown-flow";
import { PAUSE_REASON_GROUPS, pauseReasonSchema, TAKEDOWN_REASON_GROUPS, takedownReasonSchema } from "../schemas/stop-reason.schema";
import { pauseListing, takeDownListing } from "../services/stop-api";

import { UnsureNotice } from "./unsure-notice";
import { useFieldErrors } from "./use-field-errors";

type Kind = "pause" | "takedown";

/** What differs between the two dialogs: the title, the submit, the closed list and its labels, the schema. */
const KINDS: Record<Kind, { title: ListingKey; submit: ListingKey; groups: readonly string[]; reasonKey: (code: string) => ListingKey; schema: z.ZodType }> = {
  pause: {
    title: "stops.dialog.pauseTitle",
    submit: "stops.actions.pause",
    groups: PAUSE_REASON_GROUPS,
    reasonKey: pauseReasonKey,
    schema: pauseReasonSchema,
  },
  takedown: {
    title: "stops.dialog.takedownTitle",
    submit: "stops.actions.takeDown",
    groups: TAKEDOWN_REASON_GROUPS,
    reasonKey: takedownReasonKey,
    schema: takedownReasonSchema,
  },
};

/** What one press of the submit hands its action: the request's input and where its answer goes. */
type Press = {
  kind: Kind;
  input: { listingId: string; values: StopReasonValues; dataVersion: number };
  onDone: (outcome: StopOutcome) => void;
  onUnknown: () => Promise<boolean>;
};

const FAILED: StopOutcome = { kind: "sentence", sentenceKey: "stops.answers.failed", reread: false, keepValues: true };

const CHOICE_CLASS = "mt-0.5 h-4 w-4 shrink-0 accent-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/** The command of one press, with the call of its kind. */
function send(press: Press): Promise<StopOutcome | UnsureOutcome> {
  return press.kind === "pause" ? runPause({ pause: pauseListing }, press.input) : runTakedown({ takeDown: takeDownListing }, press.input);
}

/**
 * "Pause" or "Urgently unpublish" (listing-publish US-8 AC-1, AC-3, AC-5, spec section 6, E06S8-D3, D14): a "Reason"
 * radio group with the command's closed list, a "Note" with its counter in code points as stored, the submit and
 * "Cancel". A native form whose action checks both fields with the command's schema before any request, then sends one
 * request with the data version of the render on screen; the submit is held while it runs and while the section reads
 * again (`held`). Every answer but a field's problem reaches the section (`onDone`), which closes the dialog or keeps it:
 * on 409 `CONCURRENT_MODIFICATION` the values stay with the sentence, and the next send carries the re-read's version. A
 * busy server and an outcome nobody knows stay in the dialog with the values, the second until the page was read (SV-523).
 */
export function StopReasonDialog({
  kind,
  listingId,
  dataVersion,
  held = false,
  open,
  onClose,
  onDone,
  onUnknown,
}: {
  kind: Kind;
  listingId: string;
  /** The controls read's data version; the command sends it back (listing BR-3). */
  dataVersion: number;
  /** The section reads again: the data version may be old, so the submit waits. */
  held?: boolean;
  open: boolean;
  /** "Cancel", Esc, the backdrop or the close button, while no request runs. */
  onClose: () => void;
  /** Every answer that is not a field's problem or a session answer. */
  onDone: (outcome: StopOutcome) => void;
  /** After an outcome nobody knows: the page reads again, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
}) {
  const t = useTranslations("ListingPublish");
  const config = KINDS[kind];
  const baseId = useId();
  const noteId = `${baseId}-note`;
  const reasonErrorId = `${baseId}-reason-error`;
  const [values, setValues] = useState<StopReasonValues>(EMPTY_STOP_REASON);
  /** The data version of the last send: another one after an outcome nobody knows is somebody else's change. */
  const [sentVersion, setSentVersion] = useState(dataVersion);
  /** Set when the submit is pressed, cleared when its action ends: a press meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // The action reads nothing of a render: what it sends comes with the press (see `submit`).
  const [outcome, dispatch, pending] = useActionState<StopOutcome | UnsureOutcome | null, Press>(async (_previous, press) => {
    try {
      const answer = await rereadAfter(await send(press), press.onUnknown);
      if (answer.kind !== "fields" && answer.kind !== "silent" && answer.kind !== "busy" && answer.kind !== "unknown") press.onDone(answer);
      return answer;
    } catch {
      return FAILED;
    } finally {
      sending.current = false;
    }
  }, null);

  const unsure = useUnsureAnswer(outcome, onUnknown);
  const fields = useFieldErrors(config.schema, values, outcome?.kind === "fields" ? outcome.fieldErrors : undefined);

  // An answer's sentence takes the focus, else the first field in error, so a screen reader hears it (a radio of the
  // reason carries `data-invalid`, since a radio takes no `aria-invalid`).
  useEffect(() => {
    if (outcome?.kind === "sentence" || outcome?.kind === "busy" || outcome?.kind === "unknown") messageRef.current?.focus();
    else if (outcome?.kind === "fields") {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus();
    }
  }, [outcome]);

  // A press sends the values and the data version of the render on screen: `dispatch` runs the action React stored in
  // a passive effect, which a press right after a re-read would find old, while the form's `action` is the committed
  // render's (as review-decision-form.tsx does).
  const submit = () => {
    if (sending.current || unsure.held) return;
    sending.current = true;
    setSentVersion(dataVersion);
    dispatch({ kind, input: { listingId, values, dataVersion }, onDone, onUnknown });
  };
  const set = (field: keyof StopReasonValues, patch: Partial<StopReasonValues>) => {
    fields.changed(field);
    setValues((current) => ({ ...current, ...patch }));
  };
  const close = () => {
    if (!pending) onClose();
  };
  const errorOf = (field: keyof StopReasonValues) => {
    const code = fields.errorFor(field);
    return code === undefined ? undefined : t(stopErrorKey(code));
  };
  const reasonError = errorOf("reasonGroup");
  const noteError = errorOf("note");
  const busy = pending || held || unsure.held;

  return (
    <Dialog open={open} onClose={close} title={t(config.title)} closeLabel={t("stops.actions.close")}>
      <form
        ref={formRef}
        action={submit}
        // Every field is controlled: the reset React makes after a form action would clear the choice on screen.
        onReset={(event) => event.preventDefault()}
        noValidate
        className="min-w-0 space-y-4"
      >
        {outcome?.kind === "sentence" && (
          <div ref={messageRef} tabIndex={-1} className="focus:outline-none">
            <Alert tone="error">
              <p>{t(outcome.sentenceKey)}</p>
            </Alert>
          </div>
        )}
        <UnsureNotice ref={messageRef} answer={unsure} changedKey={dataVersion === sentVersion ? null : "stops.answers.concurrent"} />
        <fieldset className="min-w-0 space-y-1.5" aria-describedby={reasonError === undefined ? undefined : reasonErrorId}>
          <legend className="text-sm font-medium text-slate-700">{t("stops.dialog.reason")}</legend>
          <div className="space-y-1">
            {config.groups.map((code) => (
              <label key={code} className="flex items-start gap-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name={`${baseId}-reason`}
                  value={code}
                  checked={values.reasonGroup === code}
                  disabled={pending}
                  data-invalid={reasonError !== undefined || undefined}
                  onChange={() => set("reasonGroup", { reasonGroup: code })}
                  className={CHOICE_CLASS}
                />
                <span>{t(config.reasonKey(code))}</span>
              </label>
            ))}
          </div>
          {reasonError !== undefined && (
            <p id={reasonErrorId} className="text-sm text-rose-600">
              {reasonError}
            </p>
          )}
        </fieldset>
        <FormField id={noteId} label={t("stops.dialog.note")} error={noteError} hint={t("stops.dialog.noteCount", { count: noteCount(values.note) })}>
          <Textarea
            id={noteId}
            rows={4}
            value={values.note}
            disabled={pending}
            invalid={noteError !== undefined}
            aria-describedby={describedBy(noteId, noteError, true)}
            onChange={(event) => set("note", { note: event.target.value })}
            onBlur={() => fields.onBlur("note")}
          />
        </FormField>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" className="px-4 py-2" disabled={pending} onClick={close}>
            {t("stops.actions.cancel")}
          </Button>
          <SubmitButton fullWidth={false} disabled={busy}>
            {t(config.submit)}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
