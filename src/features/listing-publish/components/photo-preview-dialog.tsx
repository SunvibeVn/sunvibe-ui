"use client";

import { useTranslations } from "next-intl";

import { Dialog } from "@/components/ui/dialog";

import type { PhotoImageState } from "../lib/photo-image-flow";
import type { PhotoTile } from "../lib/photo-model";
import { photoImageKey } from "../lib/photo-text";

type PhotoPreviewDialogProps = {
  tile: PhotoTile;
  /** The preview; null before it is asked for. */
  image: PhotoImageState | null;
  onClose: () => void;
};

/**
 * The larger image of one READY photo (listing-publish E06-S13, spec section 6), mounted while it is open: never a new
 * tab and never a link. It says that the photo loads, or why it cannot be shown.
 */
export function PhotoPreviewDialog({ tile, image, onClose }: PhotoPreviewDialogProps) {
  const t = useTranslations("ListingPublish");
  const name = t("photos.name", { space: t(tile.labelKey), n: tile.number });
  return (
    <Dialog open onClose={onClose} title={name} closeLabel={t("photos.images.close")}>
      {image?.kind === "ready" ? (
        // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of a private photo in page memory; next/image would fetch it through the server
        <img src={image.url} alt={name} className="mx-auto max-h-[70vh] max-w-full rounded-photo object-contain" />
      ) : (
        <p role="status">{t(photoImageKey(image) ?? "photos.images.loading")}</p>
      )}
    </Dialog>
  );
}
