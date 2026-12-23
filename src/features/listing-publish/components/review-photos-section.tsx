"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useId } from "react";

import type { PhotoListRead } from "../lib/photo-model";

import { PhotoReadNotice } from "./photo-read-notice";
import { PhotoTileList } from "./photo-tile-list";

type ReviewPhotosSectionProps = {
  listingId: string;
  /** The revision's photos as the page read them, once for all its sections. */
  photos: PhotoListRead;
};

/**
 * "Photos" on the review page (listing-publish E06-S13, US-4 AC-2, spec section 6, S13-AC-9): the revision's photos in the
 * Sale's order, read only, each with the mark that the consent does not cover it now; when the unit may not be advertised
 * at all, one sentence says so in place of the marks. "Try again" reads the list alone. Nothing for a session answer.
 */
export function ReviewPhotosSection({ listingId, photos }: ReviewPhotosSectionProps) {
  const t = useTranslations("ListingPublish");
  const headingId = useId();
  const { model, outdated, retry, onRetry } = photos;
  if (model?.kind === "hidden") return null;

  let body: ReactNode;
  if (model === null) {
    body = (
      <p role="status" className="text-sm text-slate-500">
        {t("photos.loading")}
      </p>
    );
  } else if (model.kind === "error") {
    body = <PhotoReadNotice messageKey="photos.readFailed" retry={retry} onRetry={onRetry} />;
  } else {
    body = (
      <>
        {outdated && <PhotoReadNotice messageKey="photos.rereadFailed" retry={retry} onRetry={onRetry} />}
        {!model.advertisingAllowed && <p className="text-sm text-slate-700">{t("photos.rightOff")}</p>}
        {model.tiles.length === 0 ? (
          <p className="text-sm text-slate-700">{t("photos.none")}</p>
        ) : (
          <PhotoTileList listingId={listingId} tiles={model.tiles} serving={model.servingEnabled} labelledBy={headingId} />
        )}
      </>
    );
  }

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} tabIndex={-1} className="text-base font-semibold text-slate-900 focus:outline-none">
        {t("photos.heading")}
      </h2>
      {body}
    </section>
  );
}
