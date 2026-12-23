"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import type { PhotoListRead } from "../lib/photo-model";
import type { ListingKey } from "../lib/revision-text";

import { PhotoReadNotice } from "./photo-read-notice";
import { PhotoTileList } from "./photo-tile-list";

type NamedPhotoListProps = {
  listingId: string;
  /** What the photos are: "Added photos:". */
  titleKey: ListingKey;
  /** A sentence about them, under the title. */
  noteKey?: ListingKey;
  /** The photos an answer names, by id. */
  photoIds: readonly string[];
  /** The list the photos are in. */
  photos: PhotoListRead;
  /** Another section of the page says how the read of that list goes and has its "Try again": here one plain line. */
  readElsewhere?: boolean;
};

/**
 * The photos an answer names by id, as tiles of the list they are in and under their number there (listing-publish
 * E06-S13, spec section 6, E06S13-P20): the added and the removed photos of the live difference and the photos a decision
 * did not accept. Only this part waits or fails with the read of that list. Nothing when no photo is named.
 */
export function NamedPhotoList({ listingId, titleKey, noteKey, photoIds, photos, readElsewhere = false }: NamedPhotoListProps) {
  const t = useTranslations("ListingPublish");
  const titleId = useId();
  const { model, outdated, retry, onRetry } = photos;
  if (photoIds.length === 0 || model?.kind === "hidden") return null;
  const tiles = model?.kind === "ready" ? model.tiles.filter((tile) => photoIds.includes(tile.photoId)) : [];
  if (model?.kind === "ready" && tiles.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 id={titleId} className="text-sm font-semibold text-slate-900">
        {t(titleKey)}
      </h3>
      {noteKey !== undefined && <p className="text-sm text-slate-700">{t(noteKey)}</p>}
      {model === null && (
        <p role={readElsewhere ? undefined : "status"} className="text-sm text-slate-500">
          {t("photos.loading")}
        </p>
      )}
      {model?.kind === "error" &&
        (readElsewhere ? (
          <p className="text-sm text-slate-700">{t("photos.readFailed")}</p>
        ) : (
          <PhotoReadNotice messageKey="photos.readFailed" retry={retry} onRetry={onRetry} />
        ))}
      {outdated && !readElsewhere && <PhotoReadNotice messageKey="photos.rereadFailed" retry={retry} onRetry={onRetry} />}
      {model?.kind === "ready" && <PhotoTileList listingId={listingId} tiles={tiles} serving={model.servingEnabled} labelledBy={titleId} />}
    </div>
  );
}
