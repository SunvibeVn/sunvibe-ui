"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import { type ArchiveOutcome, runArchive } from "../lib/archive-flow";
import { archiveNoteCount, type ArchiveValues, EMPTY_ARCHIVE } from "../lib/archive-form";
import { archiveGroupKey, PERSON_ARCHIVE_GROUPS } from "../lib/archive-text";
import type { ListingKey } from "../lib/revision-text";
import { archiveSchema } from "../schemas/archive.schema";
import { archiveListing } from "../services/archive-api";

import { UnsureNotice } from "./unsure-notice";
import { useFieldErrors } from "./use-field-errors";

/** What one press of "Archive" hands its action: the request's input and where its answer goes. */
type Press = {
  input: { listingId: string; values: ArchiveValues; dataVersion: number };
  onDone: (outcome: ArchiveOutcome) => void;
  onUnknown: () => Promise<boolean>;
};

const FAILED: ArchiveOutcome = { kind: "failed", sentenceKey: "archive.answers.failed" };

/** The problems a field of the dialog can show: the schema's codes, and `note` and `reasonGroup` for the 400 entries. */
const ERROR_KEYS: Readonly<Record<string, ListingKey>> = {
  reasonGroup: "archive.errors.reasonGroup",
  noteTooLong: "archive.errors.noteTooLong",
  note: "archive.errors.note",
};

const CHOICE_CLASS = "mt-0.5 h-4 w-4 shrink-0 accent-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/**
 * "Archive this listing" (listing-publish US-9 AC-2, spec section 6, E06S9-D3, D7, D14): a "Reason" radio group with the
 * four groups a person gives, an optional "Note" with its counter in code points as stored, "This cannot be undone.",
 * "Cancel" and "Archive". A native form whose action checks both fields with the request's schema before any request,
 * then sends one request with the data version of the render on screen; the submit is held while it runs and while the
 * page reads again (`held`). Every answer but a field's problem reaches the section (`onDone`), which closes the dialog
 * or keeps it: on 409 `CONCURRENT_MODIFICATION` the values stay with the sentence, and the next send carries the new
 * version. A busy server and an outcome nobody knows stay in the dialog with the values, the second until the page was
 * read (SV-523). The server decides the archive.
 */
export function ArchiveDialog({
  listingId,
  dataVersion,
  held = false,
  open,
  onClose,
  onDone,
  onUnknown,
}: {
  listingId: string;
  /** The listing read's data version; the archive sends it back (listing BR-3). */
  dataVersion: number;
  /** The page reads again: the data version may be old, so the submit waits. */
  held?: boolean;
  open: boolean;
  /** "Cancel", Esc, the backdrop or the close button, while no request runs. */
  onClose: () => void;
  /** Every answer that is not a field's problem or a session answer. */
  onDone: (outcome: ArchiveOutcome) => void;
  /** After an outcome nobody knows: the page reads again, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
}) {
  const t = useTranslations("ListingPublish");
  const baseId = useId();
  const noteId = `${baseId}-note`;
  const reasonErrorId = `${baseId}-reason-error`;
  const [values, setValues] = useState<ArchiveValues>(EMPTY_ARCHIVE);
  /** The data version of the last send: another one after an outcome nobody knows is somebody else's change. */
  const [sentVersion, setSentVersion] = useState(dataVersion);
  /** Set when "Archive" is pressed, cleared when its action ends: a press meanwhile is not even queued. */
  const sending = useRef(false);
  const messageRef = useRef<HTMLDivElement>(null);

  // The action reads nothing of a render: what it sends comes with the press (see `submit`).
  const [outcome, dispatch, pending] = useActionState<ArchiveOutcome | UnsureOutcome | null, Press>(async (_previous, press) => {
    try {
      const answer = await rereadAfter(await runArchive({ archive: archiveListing }, press.input), press.onUnknown);
      if (answer.kind !== "fields" && answer.kind !== "silent" && answer.kind !== "busy" && answer.kind !== "unknown") press.onDone(answer);
      return answer;
    } catch {
      return FAILED;
    } finally {
      sending.current = false;
    }
  }, null);

  const unsure = useUnsureAnswer(outcome, onUnknown);
  const fields = useFieldErrors(archiveSchema, values, outcome?.kind === "fields" ? outcome.fieldErrors : undefined);
  const sentenceKey = outcome !== null && "sentenceKey" in outcome ? outcome.sentenceKey : null;

  // An answer's sentence takes the focus, so a screen reader hears it.
  useEffect(() => {
    if (outcome !== null && outcome.kind !== "fields") messageRef.current?.focus();
  }, [outcome]);

  // A press sends the values and the data version of the render on screen: `dispatch` runs the action React stored in
  // a passive effect, which a press right after a re-read would find old, while the form's `action` is the committed
  // render's (as review-decision-form.tsx does).
  const submit = () => {
    if (sending.current || unsure.held) return;
    sending.current = true;
    setSentVersion(dataVersion);
    dispatch({ input: { listingId, values, dataVersion }, onDone, onUnknown });
  };
  const set = (field: keyof ArchiveValues, patch: Partial<ArchiveValues>) => {
    fields.changed(field);
    setValues((current) => ({ ...current, ...patch }));
  };
  const close = () => {
    if (!pending) onClose();
  };
  const errorOf = (field: keyof ArchiveValues) => {
    const code = fields.errorFor(field);
    if (code === undefined) return undefined;
    return t(Object.hasOwn(ERROR_KEYS, code) ? (ERROR_KEYS[code] as ListingKey) : "archive.answers.failed");
  };
  const reasonError = errorOf("reasonGroup");
  const noteError = errorOf("note");

  return (
    <Dialog open={open} onClose={close} title={t("archive.dialog.title")} closeLabel={t("archive.dialog.close")}>
      <form
        action={submit}
        // Every field is controlled: the reset React makes after a form action would clear the choice on screen.
        onReset={(event) => event.preventDefault()}
        noValidate
        className="min-w-0 space-y-4"
      >
        {sentenceKey !== null && (
          <div ref={messageRef} tabIndex={-1} className="focus:outline-none">
            <Alert tone="error">
              <p>{t(sentenceKey)}</p>
            </Alert>
          </div>
        )}
        <UnsureNotice ref={messageRef} answer={unsure} changedKey={dataVersion === sentVersion ? null : "archive.answers.concurrent"} />
        <fieldset className="min-w-0 space-y-1.5" aria-describedby={reasonError === undefined ? undefined : reasonErrorId}>
          <legend className="text-sm font-medium text-slate-700">{t("archive.dialog.reason")}</legend>
          <div className="space-y-1">
            {PERSON_ARCHIVE_GROUPS.map((code) => (
              <label key={code} className="flex items-start gap-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name={`${baseId}-reason`}
                  value={code}
                  checked={values.reasonGroup === code}
                  disabled={pending}
                  onChange={() => set("reasonGroup", { reasonGroup: code })}
                  className={CHOICE_CLASS}
                />
                <span>{t(archiveGroupKey(code))}</span>
              </label>
            ))}
          </div>
          {reasonError !== undefined && (
            <p id={reasonErrorId} className="text-sm text-rose-600">
              {reasonError}
            </p>
          )}
        </fieldset>
        <FormField id={noteId} label={t("archive.dialog.note")} error={noteError} hint={t("archive.dialog.noteCount", { count: archiveNoteCount(values.note) })}>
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
        <p className="text-sm font-medium text-slate-900">{t("archive.dialog.irreversible")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" className="px-4 py-2" disabled={pending} onClick={close}>
            {t("archive.dialog.cancel")}
          </Button>
          <SubmitButton fullWidth={false} disabled={pending || held || unsure.held}>
            {t("archive.dialog.submit")}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
