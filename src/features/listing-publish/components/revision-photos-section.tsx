"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { checkingIds, type PhotosModel, photosModel, type PhotoTile } from "../lib/photo-model";
import { photoRefusalKeys } from "../lib/photo-text";
import { type ListingKey, phraseText } from "../lib/revision-text";
import { getListingRevisionPhotos, removeListingPhoto } from "../services/photo-api";

import { PhotoAnswerNotice } from "./photo-answer-notice";
import { PhotoUploadForm } from "./photo-upload-form";
import { useOwnFocus } from "./use-own-focus";
import { usePhotoPolling } from "./use-photo-polling";

type RevisionPhotosSectionProps = {
  listingId: string;
  /** The open revision; the page mounts the section anew for another one. */
  revisionNo: number;
  /** The assigned Sale of a listing that is not archived: a hint, the server decides every command. */
  viewerMayDraft: boolean;
  isDraft: boolean;
  /** The page's re-read counter: each change reads the photos again. */
  refresh: number;
  /** A photo was received or removed: the page reads the revision, whose problems name the photos, again. */
  onPhotosChanged: () => void;
};

/**
 * "Photos" of the open revision on the listing page (listing-publish E06-S11, US-3 AC-1, AC-2, spec section 6, S11-AC-13,
 * S11-AC-14): what the agreement allows, how many photos there are, and one line per photo with its space, status,
 * caption, day and photographer. No image: nothing serves the files. The drafter of a Draft removes a photo, and adds
 * one while the read says so. It reads on mount, on "Try again", on each re-read of the page and after its own commands,
 * keeping what it shows, an open form too, until the answer. After a received or a removed photo it tells the page once;
 * after any other end of a command it reads only its own list again, since a photo whose file did not arrive stays
 * listed as waiting (E06S11-P14, P17).
 *
 * While a file is being checked it follows the check by itself (listing-publish E06-S12, S12-AC-17, `usePhotoPolling`):
 * each photo says what its status means, and the page is not told, since a status changes none of the revision's
 * problems. A failed re-read after a command says that the list may be out of date; any other failed one says nothing.
 */
export function RevisionPhotosSection({ listingId, revisionNo, viewerMayDraft, isDraft, refresh, onPhotosChanged }: RevisionPhotosSectionProps) {
  const t = useTranslations("ListingPublish");
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const outdatedRef = useRef<HTMLDivElement>(null);
  const takeFocus = useOwnFocus(sectionRef);
  /** Set by "Cancel": the closed form hands the focus back to "Add photo". */
  const cancelled = useRef(false);
  /** Set after a command: the read the effect starts next answers for it. */
  const afterCommand = useRef(false);
  const [model, setModel] = useState<PhotosModel | null>(null);
  /** The photos the last list read holds as being checked. */
  const [beingChecked, setBeingChecked] = useState("");
  /** A re-read after a command failed, and none has worked since: the list shown may be out of date. */
  const [outdated, setOutdated] = useState(false);
  /** Moves for "Try again" and for the section's own re-reads. */
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);
  /** The photo whose removal runs. */
  const [removing, setRemoving] = useState<string | null>(null);
  /** The sentences of the last refused removal. */
  const [refusal, setRefusal] = useState<readonly ListingKey[]>([]);

  const startRead = usePhotoPolling({
    checking: model?.kind === "ready" && model.checking ? beingChecked : "",
    read: () => getListingRevisionPhotos(listingId, revisionNo),
    onAnswer: (result, owed) => {
      const next = photosModel(result);
      if (next.kind === "error") {
        // A failed re-read keeps what is shown, as the page does.
        setModel((current) => (current?.kind === "ready" ? current : next));
        if (owed) setOutdated(true);
        return;
      }
      // "Try again" goes away with its sentence: the focus it holds goes to the heading.
      if (outdatedRef.current?.contains(document.activeElement)) headingRef.current?.focus();
      setModel(next);
      setBeingChecked(result.ok ? checkingIds(result.data.photos) : "");
      setOutdated(false);
    },
  });
  useEffect(() => {
    const owed = afterCommand.current;
    afterCommand.current = false;
    startRead(owed);
  }, [listingId, revisionNo, refresh, attempt, startRead]);

  useEffect(() => {
    if (refusal.length > 0) takeFocus(answerRef.current);
  }, [refusal, takeFocus]);
  useEffect(() => {
    if (adding || !cancelled.current) return;
    cancelled.current = false;
    (addRef.current?.querySelector("button") ?? headingRef.current)?.focus();
  }, [adding]);

  if (model?.kind === "hidden") return null;

  const tryAgain = () => setAttempt((count) => count + 1);
  /** The section's own re-read after a command. */
  const readAgain = () => {
    afterCommand.current = true;
    tryAgain();
  };
  const retry = () => {
    setModel(null);
    tryAgain();
  };
  /** A photo came or went: one read for the section and the page, whose counter moves in the same step. */
  const changed = () => {
    readAgain();
    onPhotosChanged();
    // The button that was pressed goes away with the form or the photo.
    takeFocus(headingRef.current);
  };
  const received = () => {
    setAdding(false);
    changed();
  };
  const remove = async (photoId: string) => {
    setRemoving(photoId);
    setRefusal([]);
    const result = await removeListingPhoto(listingId, revisionNo, photoId);
    setRemoving(null);
    if (result.ok) {
      changed();
      return;
    }
    setRefusal(photoRefusalKeys(result));
    readAgain();
  };

  const drafting = viewerMayDraft && isDraft;
  const removeButton = (tile: PhotoTile) => (
    <Button
      variant="secondary"
      className="px-4 py-2"
      aria-label={t("photos.removeLabel", { n: tile.number })}
      pending={removing === tile.photoId}
      disabled={removing !== null}
      onClick={() => void remove(tile.photoId)}
    >
      {t("photos.remove")}
    </Button>
  );

  let body: ReactNode;
  if (model === null) {
    body = (
      <p role="status" className="text-sm text-slate-500">
        {t("photos.loading")}
      </p>
    );
  } else if (model.kind === "error") {
    body = (
      <div className="space-y-2">
        <Alert tone="error">
          <p>{t("photos.readFailed")}</p>
        </Alert>
        <Button variant="secondary" className="px-4 py-2" onClick={retry}>
          {t("photos.retry")}
        </Button>
      </div>
    );
  } else {
    body = (
      <div className="space-y-4">
        <div className="space-y-1 text-sm text-slate-700">
          {model.consentKeys.map((key) => (
            <p key={key}>{t(key)}</p>
          ))}
          <p aria-live="polite" className="font-medium text-slate-900">
            {t("photos.count", { count: model.count, limit: model.limit })}
          </p>
        </div>
        {refusal.length > 0 && <PhotoAnswerNotice ref={answerRef} messageKeys={refusal} />}
        {outdated && (
          <div ref={outdatedRef} className="space-y-2">
            <Alert tone="error">
              <p>{t("photos.rereadFailed")}</p>
            </Alert>
            <Button variant="secondary" className="px-4 py-2" onClick={tryAgain}>
              {t("photos.retry")}
            </Button>
          </div>
        )}
        {model.tiles.length === 0 ? (
          <p className="text-sm text-slate-500">{t("photos.empty")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {model.tiles.map((tile) => (
              <li key={tile.photoId} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-48 space-y-1 text-sm text-slate-700">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{t(tile.labelKey)}</span>
                    <Badge>{t(tile.statusKey)}</Badge>
                  </div>
                  {tile.noteKey !== null && <p className="break-words">{t(tile.noteKey)}</p>}
                  {tile.caption !== null && <p className="break-words text-slate-900">{tile.caption}</p>}
                  <p>{t("photos.capturedOn", { date: tile.capturedOn })}</p>
                  <p className="break-words">{phraseText(t, tile.photographer)}</p>
                </div>
                {drafting && removeButton(tile)}
              </li>
            ))}
          </ul>
        )}
        {drafting &&
          (adding ? (
            <PhotoUploadForm
              listingId={listingId}
              revisionNo={revisionNo}
              exteriorAllowed={model.exteriorAllowed}
              onReceived={received}
              onEnded={readAgain}
              onCancel={() => {
                cancelled.current = true;
                setAdding(false);
              }}
            />
          ) : (
            model.mayUpload && (
              <div ref={addRef}>
                <Button className="px-4 py-2" onClick={() => setAdding(true)}>
                  {t("photos.add")}
                </Button>
              </div>
            )
          ))}
      </div>
    );
  }

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-base font-semibold text-slate-900 focus:outline-none">
        {t("photos.heading")}
      </h2>
      {body}
    </section>
  );
}
