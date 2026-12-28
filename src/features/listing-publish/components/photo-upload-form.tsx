"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { useSession } from "@/features/auth/client";

import { type FieldErrors, fieldErrorsOf } from "../lib/form-state";
import { captureWindow, EMPTY_PHOTO_FORM, newUploadKey, type PhotoFormValues, sha256OfFile } from "../lib/photo-form";
import { PHOTO_STATEMENTS, photoProblemKey, photoRefusalKeys, SPACE_LABELS, spaceLabelKey, statementKey } from "../lib/photo-text";
import { uploadPhoto } from "../lib/photo-upload-flow";
import { answerKey, type ListingKey } from "../lib/revision-text";
import { photoUploadSchema } from "../schemas/photo-upload.schema";
import { createListingPhoto, getListingPhotographers } from "../services/photo-api";
import { uploadPhotoContent } from "../services/photo-upload-transport";
import type { ListingPhotographer } from "../types";

import { PhotoAnswerNotice } from "./photo-answer-notice";
import { useFieldErrors } from "./use-field-errors";
import { useOwnFocus } from "./use-own-focus";

type PhotoUploadFormProps = {
  listingId: string;
  revisionNo: number;
  /** Whether the agreement allows photos of the outside: a note only, the server decides. */
  exteriorAllowed: boolean;
  /** The photo is received: the section closes the form, reads its list again and tells the page. */
  onReceived: () => void;
  /** An upload ended without a received photo after its record was sent, which may stay on the server (E06S11-P17). */
  onEnded: () => void;
  /** "Cancel": the section closes the form; nothing is sent. */
  onCancel: () => void;
};

/** The sentences of a refused upload, or the problems of the fields. */
type PhotoFormState = { messageKeys: readonly ListingKey[]; fieldErrors?: FieldErrors };

type Staff = { kind: "loading" } | { kind: "error" } | { kind: "ready"; items: ListingPhotographer[] };

const INITIAL: PhotoFormState = { messageKeys: [] };
const FAILED: PhotoFormState = { messageKeys: [answerKey("failed")] };

/** The refusals after which the same upload key can never succeed again: the next send is another photo. */
const SPENT_KEY_CODES: ReadonlySet<string | undefined> = new Set(["MEDIA_UPLOAD_EXPIRED", "IDEMPOTENCY_KEY_REUSED"]);

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";
const FILE_CLASS =
  "cursor-pointer file:mr-3 file:cursor-pointer file:rounded-control file:border-0 file:bg-surface-muted file:px-3 file:py-1.5 file:text-small file:font-semibold file:text-ink";
const CHOICE_CLASS = "mt-0.5 h-4 w-4 shrink-0 accent-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/**
 * "Add photo" of a Draft (listing-publish E06-S11, US-3 AC-1, AC-2, spec section 6): one file with its photographer (the
 * caller unless they choose someone else), capture date, space, caption and the three statements. A native form whose
 * action checks the values with the form's schema and runs one upload, showing how much of the file went. A refusal
 * reads its sentences and keeps everything, the file and the upload key too, so the next send repeats the same photo;
 * another value or file, a key the server spent and a received photo each make the next send a new one (E06S11-P17).
 * The file is never shown.
 */
export function PhotoUploadForm({ listingId, revisionNo, exteriorAllowed, onReceived, onEnded, onCancel }: PhotoUploadFormProps) {
  const t = useTranslations("ListingPublish");
  const callerId = useSession().user?.userId;
  const baseId = useId();
  const idOf = (name: string) => `${baseId}-${name}`;
  const [values, setValues] = useState<PhotoFormValues>(EMPTY_PHOTO_FORM);
  const [staff, setStaff] = useState<Staff>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  /** How much of the file went, 0 to 100; null while no file goes. */
  const [percent, setPercent] = useState<number | null>(null);
  /** The days the date input offers; the action checks the day again. */
  const [days] = useState(() => captureWindow());
  /** The key of the photo being made; null: the next send makes one. */
  const uploadKey = useRef<string | null>(null);
  /** Set when "Upload photo" is pressed, cleared when its action ends: a submit meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const takeFocus = useOwnFocus(formRef);

  useEffect(() => {
    let dropped = false;
    void getListingPhotographers(listingId).then((result) => {
      if (dropped) return;
      if (!result.ok) {
        setStaff({ kind: "error" });
        return;
      }
      const { items } = result.data;
      setStaff({ kind: "ready", items });
      if (callerId !== undefined && items.some((item) => item.userId === callerId)) {
        setValues((current) => (current.photographerId === "" ? { ...current, photographerId: callerId } : current));
      }
    });
    return () => {
      dropped = true;
    };
  }, [listingId, callerId, attempt]);

  // The values come with the press: React runs the action it stored after the last paint, not the render on screen.
  const [state, dispatch, pending] = useActionState<PhotoFormState, PhotoFormValues>(async (_previous, sent) => {
    try {
      const parsed = photoUploadSchema.safeParse(sent);
      if (!parsed.success) return { messageKeys: [], fieldErrors: fieldErrorsOf(parsed.error) };
      uploadKey.current ??= newUploadKey();
      const outcome = await uploadPhoto(
        { values: parsed.data, uploadKey: uploadKey.current },
        {
          hash: sha256OfFile,
          create: (body) => createListingPhoto(listingId, revisionNo, body),
          put: (content) => {
            setPercent(0);
            return uploadPhotoContent({
              listingId,
              ...content,
              onProgress: (bytes, total) => setPercent(total > 0 ? Math.min(100, Math.floor((bytes / total) * 100)) : 0),
            });
          },
          readAgain: onReceived,
        },
      );
      if (outcome.kind === "received") {
        uploadKey.current = null;
        return INITIAL;
      }
      if (outcome.answer.kind === "http" && SPENT_KEY_CODES.has(outcome.answer.code)) uploadKey.current = null;
      onEnded();
      return { messageKeys: photoRefusalKeys(outcome.answer) };
    } catch {
      // The browser cannot read the file any more: nothing was sent.
      return FAILED;
    } finally {
      sending.current = false;
      setPercent(null);
    }
  }, INITIAL);

  const fields = useFieldErrors(photoUploadSchema, values, state.fieldErrors);

  // The form takes the focus from the button that opened it.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input")?.focus();
  }, []);
  // The sentences of an answer take the focus, so a screen reader hears them; else the first field with a problem does.
  useEffect(() => {
    if (state.messageKeys.length > 0) takeFocus(messageRef.current);
    else if (state.fieldErrors !== undefined) takeFocus(formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]'));
  }, [state, takeFocus]);

  const submit = () => {
    if (sending.current) return;
    sending.current = true;
    dispatch(values);
  };
  const set = (field: keyof PhotoFormValues, patch: Partial<PhotoFormValues>) => {
    // Another value or file is another photo: the same key with another body is refused.
    uploadKey.current = null;
    fields.changed(field);
    setValues((current) => ({ ...current, ...patch }));
  };
  const errorText = (field: keyof PhotoFormValues): string | undefined => {
    const problem = fields.errorFor(field);
    return problem === undefined ? undefined : t(photoProblemKey(problem));
  };

  const fileId = idOf("file");
  const fileError = errorText("file");
  const photographerId = idOf("photographer");
  // The caller may be preselected after a send without a photographer.
  const photographerError = values.photographerId === "" ? errorText("photographerId") : undefined;
  const dateId = idOf("capturedOn");
  const dateError = errorText("capturedOn");
  const spaceId = idOf("spaceLabel");
  const spaceError = errorText("spaceLabel");
  const exteriorNote = values.spaceLabel === "EXTERIOR" && !exteriorAllowed;
  const captionId = idOf("caption");
  const captionError = errorText("caption");
  const statementsErrorId = idOf("statements-error");
  const statementsError = PHOTO_STATEMENTS.map(errorText).find((error) => error !== undefined);

  return (
    <form
      ref={formRef}
      action={submit}
      // Every field is controlled and the file input keeps its file: the reset React makes after a form action would
      // clear them on screen while the state keeps them, so a refused upload would look emptied.
      onReset={(event) => event.preventDefault()}
      noValidate
      className="min-w-0 space-y-4 rounded-lg border border-slate-200 p-3 sm:p-4"
    >
      {!pending && state.messageKeys.length > 0 && <PhotoAnswerNotice ref={messageRef} messageKeys={state.messageKeys} />}
      <FormField id={fileId} label={t("photos.form.file")} error={fileError}>
        <Input
          id={fileId}
          type="file"
          compact
          accept={ACCEPT}
          required
          disabled={pending}
          invalid={fileError !== undefined}
          aria-describedby={describedBy(fileId, fileError)}
          className={FILE_CLASS}
          onChange={(event) => set("file", { file: event.target.files?.[0] ?? null })}
        />
      </FormField>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <FormField id={photographerId} label={t("photos.form.photographer")} error={photographerError}>
            <Select
              id={photographerId}
              compact
              required
              value={values.photographerId}
              disabled={pending || staff.kind !== "ready"}
              invalid={photographerError !== undefined}
              aria-describedby={describedBy(photographerId, photographerError)}
              onChange={(event) => set("photographerId", { photographerId: event.target.value })}
            >
              <option value="">{staff.kind === "loading" ? t("photos.form.photographersLoading") : t("photos.form.choose")}</option>
              {staff.kind === "ready" &&
                staff.items.map((item) => (
                  <option key={item.userId} value={item.userId}>
                    {item.displayName}
                  </option>
                ))}
            </Select>
          </FormField>
          {staff.kind === "error" && (
            <div className="space-y-2">
              <Alert tone="error">
                <p>{t("photos.form.photographersFailed")}</p>
              </Alert>
              <Button
                variant="secondary"
                className="px-4 py-2"
                onClick={() => {
                  setStaff({ kind: "loading" });
                  setAttempt((count) => count + 1);
                }}
              >
                {t("photos.retry")}
              </Button>
            </div>
          )}
        </div>
        <FormField id={dateId} label={t("photos.form.capturedOn")} error={dateError}>
          <Input
            id={dateId}
            type="date"
            compact
            required
            min={days.earliest}
            max={days.latest}
            value={values.capturedOn}
            disabled={pending}
            invalid={dateError !== undefined}
            aria-describedby={describedBy(dateId, dateError)}
            onChange={(event) => set("capturedOn", { capturedOn: event.target.value })}
            onBlur={() => values.capturedOn !== "" && fields.onBlur("capturedOn")}
          />
        </FormField>
        <FormField id={spaceId} label={t("photos.form.spaceLabel")} error={spaceError} hint={exteriorNote ? t("photos.form.exteriorNote") : undefined}>
          <Select
            id={spaceId}
            compact
            required
            value={values.spaceLabel}
            disabled={pending}
            invalid={spaceError !== undefined}
            aria-describedby={describedBy(spaceId, spaceError, exteriorNote)}
            onChange={(event) => set("spaceLabel", { spaceLabel: event.target.value as PhotoFormValues["spaceLabel"] })}
          >
            <option value="">{t("photos.form.choose")}</option>
            {SPACE_LABELS.map((code) => (
              <option key={code} value={code}>
                {t(spaceLabelKey(code))}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={captionId} label={t("photos.form.caption")} error={captionError}>
          <Input
            id={captionId}
            type="text"
            compact
            autoComplete="off"
            spellCheck={false}
            value={values.caption}
            disabled={pending}
            invalid={captionError !== undefined}
            aria-describedby={describedBy(captionId, captionError)}
            onChange={(event) => set("caption", { caption: event.target.value })}
            onBlur={() => fields.onBlur("caption")}
          />
        </FormField>
      </div>
      <fieldset className="min-w-0 space-y-1.5">
        <legend className="text-sm font-medium text-slate-700">{t("photos.form.statements")}</legend>
        {PHOTO_STATEMENTS.map((statement) => (
          <label key={statement} className="flex items-start gap-2 text-sm text-slate-800">
            <input
              type="checkbox"
              required
              checked={values[statement]}
              disabled={pending}
              aria-invalid={fields.errorFor(statement) !== undefined || undefined}
              aria-describedby={statementsError === undefined ? undefined : statementsErrorId}
              onChange={(event) => set(statement, { [statement]: event.target.checked })}
              className={CHOICE_CLASS}
            />
            <span>{t(statementKey(statement))}</span>
          </label>
        ))}
        {statementsError !== undefined && (
          <p id={statementsErrorId} className="text-small text-error">
            {statementsError}
          </p>
        )}
      </fieldset>
      {percent !== null && (
        <div
          role="progressbar"
          aria-label={t("photos.form.submit")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="space-y-1.5 text-sm text-slate-700"
        >
          <p>{t("photos.form.progress", { percent })}</p>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-violet-600" style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <SubmitButton fullWidth={false}>{t("photos.form.submit")}</SubmitButton>
        <Button variant="secondary" className="px-4 py-2" disabled={pending} onClick={onCancel}>
          {t("photos.form.cancel")}
        </Button>
      </div>
    </form>
  );
}
