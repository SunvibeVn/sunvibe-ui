"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";

import { photoImageKey } from "../lib/photo-text";
import type { ListingPublicPreview } from "../types";

import { usePhotoImages } from "./use-photo-images";

type PublicPreviewPhotoListProps = {
  listingId: string;
  /** The photos the revision would show, in the order the public would see them. */
  photos: ListingPublicPreview["photos"];
};

/**
 * The photos of a revision as the public would see them (listing-publish E06-S14, spec section 6, S14-AC-23): the
 * thumbnail, "Cover" on one of them and the caption as typed. Nothing the public would not see is said, the space
 * included. The images are the page's own, shared with its photo list: a frame is empty or says why as there, and an
 * hour's budget that is used up is said once, above the list.
 */
export function PublicPreviewPhotoList({ listingId, photos }: PublicPreviewPhotoListProps) {
  const t = useTranslations("ListingPublish");
  const { imageOf, budgetUsed } = usePhotoImages(
    listingId,
    photos.map((photo) => photo.photoId),
    true,
  );
  return (
    <div className="space-y-3">
      {budgetUsed && (
        <p role="status" className="text-sm text-slate-700">
          {t("photos.images.budget")}
        </p>
      )}
      <ul className="flex flex-wrap gap-3">
        {photos.map((photo, index) => {
          const image = imageOf(photo.photoId, "thumbnail");
          const missing = image?.kind === "budget" ? null : photoImageKey(image);
          return (
            <li key={photo.photoId} className="w-28 space-y-1 text-sm sm:w-40">
              <div className="flex aspect-[4/3] w-28 shrink-0 items-center justify-center overflow-hidden rounded-photo bg-surface-muted text-center text-caption text-ink-muted sm:w-40">
                {image?.kind === "ready" && (
                  // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of a private photo in page memory; next/image would fetch it through the server
                  <img src={image.url} alt={t("preview.photoName", { n: index + 1 })} className="h-full w-full object-contain" />
                )}
                {missing !== null && <span className="p-2">{t(missing)}</span>}
              </div>
              {photo.cover && <Badge>{t("photos.cover")}</Badge>}
              {photo.caption !== null && <p className="break-words text-slate-900">{photo.caption}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
