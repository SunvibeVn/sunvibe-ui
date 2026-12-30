"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

import { type ArrangementValues, movePhoto } from "../lib/photo-arrangement-form";
import type { PhotoTile } from "../lib/photo-model";
import { photoRefusalKeys } from "../lib/photo-text";
import { answerKey, type ListingKey } from "../lib/revision-text";
import { arrangeListingPhotos } from "../services/photo-api";

import { PhotoAnswerNotice } from "./photo-answer-notice";
import { useOwnFocus } from "./use-own-focus";

type PhotoArrangementFormProps = {
  listingId: string;
  revisionNo: number;
  /** The Draft's photos when the form opens; a list read later does not change the form. */
  tiles: readonly PhotoTile[];
  /** Their order and cover when the form opens. */
  initial: ArrangementValues;
  /** The arrangement is saved: the section closes the form, reads its list again and tells the page. */
  onSaved: () => void;
  /** The Draft's photos are not these any more: the section closes the form and says so. */
  onListChanged: () => void;
  /** Nobody knows whether the arrangement was saved (SV-523): the section reads its list again. */
  onUnknown: () => void;
  /** "Cancel": the section closes the form; nothing is sent. */
  onCancel: () => void;
};

type Direction = "up" | "down";

/** The sentences of a refused save. */
type ArrangementState = { messageKeys: readonly ListingKey[] };

const INITIAL: ArrangementState = { messageKeys: [] };

const CHOICE_CLASS = "mt-0.5 h-4 w-4 shrink-0 accent-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/**
 * "Cover and order" of a Draft (listing-publish E06-S13, US-3 AC-4, spec section 6): the photos in their order, each with
 * "Move up", "Move down" and the one choice of the cover, sent once as a whole list by "Save". It arranges the photos it
 * opened with, so a list read meanwhile never moves a row under the pointer; the server refuses a list that is not the
 * Draft's any more. Any other refusal reads its sentence and keeps what was arranged; the same arrangement may go twice.
 */
export function PhotoArrangementForm({
  listingId,
  revisionNo,
  tiles,
  initial,
  onSaved,
  onListChanged,
  onUnknown,
  onCancel,
}: PhotoArrangementFormProps) {
  const t = useTranslations("ListingPublish");
  const baseId = useId();
  const moveId = (direction: Direction, photoId: string) => `${baseId}-${direction}-${photoId}`;
  const [photos] = useState(() => new Map(tiles.map((tile) => [tile.photoId, tile])));
  const [values, setValues] = useState(initial);
  /** The move whose photo keeps the focus once its row stands in its new place. */
  const moved = useRef<{ photoId: string; direction: Direction } | null>(null);
  /** Set when "Save" is pressed, cleared when its action ends: a submit meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const takeFocus = useOwnFocus(formRef);

  // The values come with the press: React runs the action it stored after the last paint, not the render on screen.
  const [state, dispatch, pending] = useActionState<ArrangementState, ArrangementValues>(async (_previous, sent) => {
    try {
      const answer = await arrangeListingPhotos(listingId, revisionNo, sent);
      if (answer.ok) {
        onSaved();
        return INITIAL;
      }
      if (answer.kind === "http" && answer.code === "PHOTO_LIST_CHANGED") {
        onListChanged();
        return INITIAL;
      }
      const messageKeys = photoRefusalKeys(answer);
      if (messageKeys.includes(answerKey("unknown"))) onUnknown();
      return { messageKeys };
    } catch {
      onUnknown();
      return { messageKeys: [answerKey("unknown")] };
    } finally {
      sending.current = false;
    }
  }, INITIAL);

  // The form takes the focus from the button that opened it.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input")?.focus();
  }, []);
  // A row that moves loses the focus, and at an end its pressed button is disabled: the other one of the photo takes it.
  useLayoutEffect(() => {
    if (moved.current === null) return;
    const { photoId, direction } = moved.current;
    moved.current = null;
    const button = [direction, direction === "up" ? "down" : "up"]
      .map((name) => document.getElementById(`${baseId}-${name}-${photoId}`))
      .find((element) => element instanceof HTMLButtonElement && !element.disabled);
    button?.focus();
  }, [values, baseId]);
  // The sentence of a refusal takes the focus, so a screen reader hears it.
  useEffect(() => {
    if (state.messageKeys.length > 0) takeFocus(messageRef.current);
  }, [state, takeFocus]);

  const submit = () => {
    if (sending.current) return;
    sending.current = true;
    dispatch(values);
  };
  const move = (photoId: string, direction: Direction) => {
    moved.current = { photoId, direction };
    setValues((current) => movePhoto(current, photoId, direction));
  };

  const rows = values.photoIds.flatMap((photoId) => photos.get(photoId) ?? []);
  return (
    <form
      ref={formRef}
      action={submit}
      // The radios are controlled: the reset React makes after a form action would clear the cover on screen while the
      // state keeps it, so a refused save would look emptied.
      onReset={(event) => event.preventDefault()}
      noValidate
      className="min-w-0 space-y-4 rounded-lg border border-slate-200 p-3 sm:p-4"
    >
      {!pending && state.messageKeys.length > 0 && <PhotoAnswerNotice ref={messageRef} messageKeys={state.messageKeys} />}
      <fieldset className="min-w-0 space-y-1.5">
        <legend className="text-sm font-medium text-slate-700">{t("photos.arrangement.title")}</legend>
        <ol className="divide-y divide-slate-100">
          {rows.map(({ photoId, labelKey, caption }, index) => {
            const name = { space: t(labelKey), n: index + 1 };
            return (
              <li key={photoId} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-40 space-y-1 text-sm">
                  <p className="font-semibold text-slate-900">{t("photos.name", name)}</p>
                  {caption !== null && <p className="break-words text-slate-700">{caption}</p>}
                  <label className="flex w-fit items-start gap-2 text-slate-800">
                    <input
                      type="radio"
                      name={`${baseId}-cover`}
                      aria-label={t("photos.arrangement.coverLabel", name)}
                      checked={values.coverPhotoId === photoId}
                      disabled={pending}
                      onChange={() => setValues((current) => ({ ...current, coverPhotoId: photoId }))}
                      className={CHOICE_CLASS}
                    />
                    <span>{t("photos.cover")}</span>
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    id={moveId("up", photoId)}
                    variant="secondary"
                    className="px-4 py-2"
                    aria-label={t("photos.arrangement.upLabel", name)}
                    disabled={pending || index === 0}
                    onClick={() => move(photoId, "up")}
                  >
                    {t("photos.arrangement.up")}
                  </Button>
                  <Button
                    id={moveId("down", photoId)}
                    variant="secondary"
                    className="px-4 py-2"
                    aria-label={t("photos.arrangement.downLabel", name)}
                    disabled={pending || index === rows.length - 1}
                    onClick={() => move(photoId, "down")}
                  >
                    {t("photos.arrangement.down")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <SubmitButton fullWidth={false}>{pending ? t("photos.arrangement.saving") : t("photos.arrangement.save")}</SubmitButton>
        <Button variant="secondary" className="px-4 py-2" disabled={pending} onClick={onCancel}>
          {t("photos.form.cancel")}
        </Button>
      </div>
    </form>
  );
}
