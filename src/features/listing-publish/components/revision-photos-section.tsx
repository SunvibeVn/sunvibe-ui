"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { checkEnded, checkingIds, type PhotoRetry, type PhotosModel, photosModel, type PhotoTile } from "../lib/photo-model";
import { photoRefusalKeys } from "../lib/photo-text";
import type { ListingKey } from "../lib/revision-text";
import { getListingRevisionPhotos, removeListingPhoto } from "../services/photo-api";

import { PhotoAnswerNotice } from "./photo-answer-notice";
import { PhotoArrangementForm } from "./photo-arrangement-form";
import { PhotoReadNotice } from "./photo-read-notice";
import { PhotoTileList } from "./photo-tile-list";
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
  /**
   * A photo was received or removed, or their order and cover were saved or refused because the photos had changed: the
   * page reads the revision, whose problems name the photos, again.
   */
  onPhotosChanged: () => void;
  /** The check of a photo ended, or may have ended before the list read after a mount or a command (E06S13-D15). */
  onPhotosChecked?: () => void;
};

/**
 * "Photos" of the open revision on the listing page (listing-publish E06-S11, US-3 AC-1, AC-2, spec section 6, S11-AC-13,
 * S11-AC-14): what the agreement allows, or that the unit may not be advertised now, how many photos there are, and the
 * photos with their images (`PhotoTileList`). The drafter of a Draft removes a photo, also as one that breaks the photo
 * rules, which is asked first, sets the cover and the order, and adds a photo while the read says so; one form at a time
 * stands in the place of the two buttons (listing-publish E06-S13, E06S13-P24). It reads on mount, on "Try again", on each
 * re-read of the page and after its own commands, keeping what it shows, an open form too, until the answer. After a
 * received or a removed photo, a saved arrangement and one refused because the photos had changed it tells the page
 * once; after any other end of a command it reads only its own list again, since a photo whose file did not arrive
 * stays listed as waiting (E06S11-P14, P17).
 *
 * While a file is being checked it follows the check by itself (listing-publish E06-S12, S12-AC-17, `usePhotoPolling`):
 * each photo says what its status means. The page is told once when a list shows that a check ended, since the Draft's
 * problems name a photo that is not ready (`onPhotosChecked`, E06S13-D15). A failed re-read after a command says that the
 * list may be out of date; any other failed one says nothing.
 */
export function RevisionPhotosSection({
  listingId,
  revisionNo,
  viewerMayDraft,
  isDraft,
  refresh,
  onPhotosChanged,
  onPhotosChecked,
}: RevisionPhotosSectionProps) {
  const t = useTranslations("ListingPublish");
  const headingId = useId();
  const baseId = useId();
  const idOf = (name: string) => `${baseId}-${name}`;
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const takeFocus = useOwnFocus(sectionRef);
  /** Set after a command: the read the effect starts next answers for it. */
  const afterCommand = useRef(false);
  /** The photos the earlier list held as being checked; null with no list since the mount or the last command. */
  const earlier = useRef<string | null>(null);
  const [model, setModel] = useState<PhotosModel | null>(null);
  /** The photos the last list read holds as being checked. */
  const [beingChecked, setBeingChecked] = useState("");
  /** A re-read after a command failed, and none has worked since: the list shown may be out of date. */
  const [outdated, setOutdated] = useState(false);
  const [retry, setRetry] = useState<PhotoRetry>("none");
  /** Moves for "Try again" and for the section's own re-reads. */
  const [attempt, setAttempt] = useState(0);
  /** The form that is open in the place of the two buttons. */
  const [form, setForm] = useState<"upload" | "arrangement" | null>(null);
  /** The photo whose removal runs. */
  const [removing, setRemoving] = useState<string | null>(null);
  /** The photo that is asked about: whether it breaks the photo rules. */
  const [asking, setAsking] = useState<string | null>(null);
  /** The button that takes the focus once it is on screen, by its id: a new object for each time. */
  const [focusOn, setFocusOn] = useState<{ id: string } | null>(null);
  /** The sentences of the last refused removal, or of an arrangement of photos that had changed. */
  const [refusal, setRefusal] = useState<readonly ListingKey[]>([]);

  const startRead = usePhotoPolling({
    checking: model?.kind === "ready" && model.checking ? beingChecked : "",
    read: () => getListingRevisionPhotos(listingId, revisionNo),
    onAnswer: (result, owed) => {
      const next = photosModel(result);
      // The read after a command has no earlier list to compare with, and none is left when it fails.
      if (owed) earlier.current = null;
      if (next.kind === "error") {
        // A failed re-read keeps what is shown, as the page does.
        setModel((current) => (current?.kind === "ready" ? current : next));
        setRetry((current) => (current === "running" ? "failedAgain" : current));
        if (owed) setOutdated(true);
        return;
      }
      setModel(next);
      setBeingChecked(result.ok ? checkingIds(result.data.photos) : "");
      setOutdated(false);
      setRetry("none");
      if (!result.ok) return;
      const ended = checkEnded(earlier.current, result.data.photos);
      earlier.current = checkingIds(result.data.photos);
      if (ended) onPhotosChecked?.();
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
  // A closed form or question gives the focus back to its button, and the question opens on its safe answer.
  useEffect(() => {
    if (focusOn !== null) (document.getElementById(focusOn.id) ?? headingRef.current)?.focus();
  }, [focusOn]);

  if (model?.kind === "hidden") return null;

  /** The section's own re-read after a command. */
  const readAgain = () => {
    afterCommand.current = true;
    setRetry("none");
    setAttempt((count) => count + 1);
  };
  const tryAgain = () => {
    setRetry("running");
    setAttempt((count) => count + 1);
  };
  /** The photos are not those the page knew: one read for the section and the page, whose counter moves in the same step. */
  const changed = () => {
    readAgain();
    onPhotosChanged();
    // The button that was pressed goes away with the form or the photo.
    takeFocus(headingRef.current);
  };
  const cancelForm = (button: "add" | "arrange") => {
    setForm(null);
    setFocusOn({ id: idOf(button) });
  };
  const received = () => {
    setForm(null);
    changed();
  };
  const arranged = (answer: readonly ListingKey[]) => {
    setForm(null);
    setRefusal(answer);
    changed();
  };
  const remove = async (photoId: string, breaksRules: boolean) => {
    setRemoving(photoId);
    setRefusal([]);
    const result = breaksRules
      ? await removeListingPhoto(listingId, revisionNo, photoId, undefined, { breaksRules })
      : await removeListingPhoto(listingId, revisionNo, photoId);
    setRemoving(null);
    setAsking((current) => (current === photoId ? null : current));
    if (result.ok) {
      changed();
      return;
    }
    setRefusal(photoRefusalKeys(result));
    readAgain();
  };

  const drafting = viewerMayDraft && isDraft;
  const removals = ({ photoId, number, hasContent }: PhotoTile) =>
    asking === photoId ? (
      <div className="space-y-2 rounded-lg border border-slate-200 p-3">
        <p className="text-sm text-slate-900">{t("photos.breaksRules.question")}</p>
        <div className="flex flex-wrap gap-2">
          <Button className="px-4 py-2" pending={removing === photoId} disabled={removing !== null} onClick={() => void remove(photoId, true)}>
            {t("photos.breaksRules.confirm")}
          </Button>
          <Button
            id={idOf("keep")}
            variant="secondary"
            className="px-4 py-2"
            disabled={removing !== null}
            onClick={() => {
              setAsking(null);
              setFocusOn({ id: idOf(photoId) });
            }}
          >
            {t("photos.breaksRules.keep")}
          </Button>
        </div>
      </div>
    ) : (
      <>
        <Button
          variant="secondary"
          className="px-4 py-2"
          aria-label={t("photos.removeLabel", { n: number })}
          pending={removing === photoId}
          disabled={removing !== null}
          onClick={() => void remove(photoId, false)}
        >
          {t("photos.remove")}
        </Button>
        {hasContent && (
          <Button
            id={idOf(photoId)}
            variant="secondary"
            className="px-4 py-2"
            aria-label={t("photos.breaksRules.removeLabel", { n: number })}
            disabled={removing !== null}
            onClick={() => {
              setAsking(photoId);
              setFocusOn({ id: idOf("keep") });
            }}
          >
            {t("photos.breaksRules.remove")}
          </Button>
        )}
      </>
    );

  let body: ReactNode;
  if (model === null) {
    body = (
      <p role="status" className="text-sm text-slate-500">
        {t("photos.loading")}
      </p>
    );
  } else if (model.kind === "error") {
    body = <PhotoReadNotice messageKey="photos.readFailed" retry={retry} onRetry={tryAgain} />;
  } else {
    body = (
      <div className="space-y-4">
        <div className="space-y-1 text-sm text-slate-700">
          {model.advertisingAllowed ? model.consentKeys.map((key) => <p key={key}>{t(key)}</p>) : <p>{t("photos.rightOff")}</p>}
          <p aria-live="polite" className="font-medium text-slate-900">
            {t("photos.count", { count: model.count, limit: model.limit })}
          </p>
        </div>
        {refusal.length > 0 && <PhotoAnswerNotice ref={answerRef} messageKeys={refusal} />}
        {outdated && <PhotoReadNotice messageKey="photos.rereadFailed" retry={retry} onRetry={tryAgain} />}
        {model.intakePaused && (
          <Alert tone="info">
            <p>{t("photos.refusals.MEDIA_INTAKE_PAUSED")}</p>
          </Alert>
        )}
        {model.tiles.length === 0 ? (
          <p className="text-sm text-slate-500">{t("photos.empty")}</p>
        ) : (
          <PhotoTileList listingId={listingId} tiles={model.tiles} serving={model.servingEnabled} actions={drafting ? removals : undefined} />
        )}
        {drafting && form === "upload" && (
          <PhotoUploadForm
            listingId={listingId}
            revisionNo={revisionNo}
            exteriorAllowed={model.exteriorAllowed}
            onReceived={received}
            onEnded={readAgain}
            onCancel={() => cancelForm("add")}
          />
        )}
        {drafting && form === "arrangement" && (
          <PhotoArrangementForm
            listingId={listingId}
            revisionNo={revisionNo}
            tiles={model.tiles}
            initial={{ photoIds: model.tiles.map((tile) => tile.photoId), coverPhotoId: model.tiles.find((tile) => tile.cover)?.photoId ?? null }}
            onSaved={() => arranged([])}
            onListChanged={() => arranged(["photos.refusals.PHOTO_LIST_CHANGED"])}
            onUnknown={readAgain}
            onCancel={() => cancelForm("arrange")}
          />
        )}
        {drafting && form === null && (
          <div className="flex flex-wrap gap-2">
            {model.tiles.length > 0 && (
              <Button id={idOf("arrange")} variant="secondary" className="px-4 py-2" onClick={() => setForm("arrangement")}>
                {t("photos.arrangement.title")}
              </Button>
            )}
            {model.mayUpload && (
              <Button id={idOf("add")} className="px-4 py-2" onClick={() => setForm("upload")}>
                {t("photos.add")}
              </Button>
            )}
          </div>
        )}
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
