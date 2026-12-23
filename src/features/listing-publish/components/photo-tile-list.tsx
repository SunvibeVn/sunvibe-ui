"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import type { PhotoTile } from "../lib/photo-model";

import { PhotoPreviewDialog } from "./photo-preview-dialog";
import { PhotoTileCard } from "./photo-tile-card";
import { usePhotoImages } from "./use-photo-images";

type PhotoTileListProps = {
  listingId: string;
  tiles: readonly PhotoTile[];
  /** The API serves the photos' images now. */
  serving: boolean;
  /** The id of what names the list. */
  labelledBy?: string;
  /** The commands of one photo, after "Open photo". */
  actions?: (tile: PhotoTile) => ReactNode;
};

/**
 * Photos with their images, wherever staff see them (listing-publish E06-S13, spec section 6, E06S13-P22): the photos
 * section, the review page, the live difference and a decision. "Open photo" of a READY photo shows its larger image,
 * which goes when the photo leaves the list. An hour's budget of images that is used up is said once, above the list.
 */
export function PhotoTileList({ listingId, tiles, serving, labelledBy, actions }: PhotoTileListProps) {
  const t = useTranslations("ListingPublish");
  const showable = tiles.filter((tile) => tile.showable);
  const { imageOf, want, forget, budgetUsed } = usePhotoImages(
    listingId,
    showable.map((tile) => tile.photoId),
    serving,
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = showable.find((tile) => tile.photoId === openId);
  // The photo left the list: its dialog must not come back by itself with it.
  if (openId !== null && opened === undefined) setOpenId(null);

  const open = (photoId: string) => {
    setOpenId(photoId);
    want(photoId, "preview");
  };
  const close = () => {
    setOpenId(null);
    forget();
  };
  return (
    <div className="space-y-3">
      {budgetUsed && (
        <p role="status" className="text-sm text-slate-700">
          {t("photos.images.budget")}
        </p>
      )}
      <ul aria-labelledby={labelledBy} className="divide-y divide-slate-100">
        {tiles.map((tile) => (
          <PhotoTileCard
            key={tile.photoId}
            tile={tile}
            image={imageOf(tile.photoId, "thumbnail")}
            onOpen={tile.showable ? () => open(tile.photoId) : undefined}
            actions={actions?.(tile)}
          />
        ))}
      </ul>
      {opened !== undefined && <PhotoPreviewDialog tile={opened} image={imageOf(opened.photoId, "preview")} onClose={close} />}
    </div>
  );
}
