"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import type { PhotoImageState } from "../lib/photo-image-flow";
import type { PhotoTile } from "../lib/photo-model";
import { photoImageKey } from "../lib/photo-text";
import { phraseText } from "../lib/revision-text";

type PhotoTileCardProps = {
  tile: PhotoTile;
  /** The thumbnail; null before it is asked for. */
  image: PhotoImageState | null;
  /** Opens the larger image; absent for a photo that has none. */
  onOpen?: () => void;
  /** The commands of the photo, after "Open photo". */
  actions?: ReactNode;
};

/**
 * One photo of a list (listing-publish E06-S13, spec section 6): its image, space, status and marks, then its note,
 * caption, day and photographer. The image is the page's own copy, never a link: a frame that stays empty while it is
 * read or the hour's budget is used up, which the list says once, and says why another image cannot be shown.
 */
export function PhotoTileCard({ tile, image, onOpen, actions }: PhotoTileCardProps) {
  const t = useTranslations("ListingPublish");
  const missing = image?.kind === "budget" ? null : photoImageKey(image);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      {tile.showable && (
        <div className="flex aspect-[4/3] w-28 shrink-0 items-center justify-center overflow-hidden rounded-photo bg-surface-muted text-center text-caption text-ink-muted sm:w-40">
          {image?.kind === "ready" && (
            // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of a private photo in page memory; next/image would fetch it through the server
            <img src={image.url} alt={t("photos.name", { space: t(tile.labelKey), n: tile.number })} className="h-full w-full object-contain" />
          )}
          {missing !== null && <span className="p-2">{t(missing)}</span>}
        </div>
      )}
      <div className="min-w-0 flex-1 basis-40 space-y-1 text-sm text-slate-700">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-900">{t(tile.labelKey)}</span>
          <Badge>{t(tile.statusKey)}</Badge>
          {tile.cover && <Badge>{t("photos.cover")}</Badge>}
          {tile.notCovered && <Badge wrap>{t("photos.notCovered")}</Badge>}
        </div>
        {tile.noteKey !== null && <p className="break-words">{t(tile.noteKey)}</p>}
        {tile.caption !== null && <p className="break-words text-slate-900">{tile.caption}</p>}
        <p>{t("photos.capturedOn", { date: tile.capturedOn })}</p>
        <p className="break-words">{phraseText(t, tile.photographer)}</p>
      </div>
      {(onOpen !== undefined || actions !== undefined) && (
        <div className="flex flex-wrap gap-2">
          {onOpen !== undefined && (
            <Button variant="secondary" className="px-4 py-2" aria-label={t("photos.openLabel", { n: tile.number })} onClick={onOpen}>
              {t("photos.open")}
            </Button>
          )}
          {actions}
        </div>
      )}
    </li>
  );
}
