"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { createPhotoImages, type PhotoImagesHolder, type PhotoImageState } from "../lib/photo-image-flow";
import { getListingPhotoImage, type PhotoVariant } from "../services/photo-image-transport";

/** The images of the page on screen, shared by all its lists; the last list that closes leaves it empty. */
const images = createPhotoImages({
  read: (listingId, photoId, variant, signal) => getListingPhotoImage(listingId, photoId, variant, { signal }),
  createUrl: (blob) => URL.createObjectURL(blob),
  revokeUrl: (url) => URL.revokeObjectURL(url),
  wait: (ms, then) => {
    const timer = setTimeout(then, ms);
    return () => clearTimeout(timer);
  },
});

const UNAVAILABLE: PhotoImageState = { kind: "unavailable" };

export type PhotoImagesView = {
  /** The image's state now, null before it is asked for or when the photo is not of this list. */
  imageOf: (photoId: string, variant: PhotoVariant) => PhotoImageState | null;
  /** A person asks for an image: read, and read anew when the budget refused it before. */
  want: (photoId: string, variant: PhotoVariant) => void;
  /** The person closed what they asked for: it does not come back with the page or with serving. */
  forget: () => void;
  /** The hour's thumbnails are used up. */
  budgetUsed: boolean;
};

/**
 * The private images of one list of photos (listing-publish E06-S13, spec section 6, E06S13-P13): `photoIds` are its
 * READY photos, whose thumbnails it asks for by itself. With `serving` off nothing is asked, and each photo reads
 * "unavailable". A page the browser puts away (`pagehide`) holds no image; back on it they are asked for again.
 */
export function usePhotoImages(listingId: string, photoIds: readonly string[], serving: boolean): PhotoImagesView {
  // An id has no space; the same photos in a list read again are the same text, so nothing is asked anew.
  const shown = photoIds.join(" ");
  const holderRef = useRef<PhotoImagesHolder | null>(null);
  /** What a person asked for last, while it is open: it comes back with the page and with serving. */
  const wanted = useRef<{ photoId: string; variant: PhotoVariant } | null>(null);
  /** The holder in a new wrapper after each change and each `show`, so that the list renders what the store has now. */
  const [held, setHeld] = useState<{ holder: PhotoImagesHolder } | null>(null);

  // Before the effect below, which uses the holder.
  useEffect(() => {
    const holder = images.open(() => setHeld({ holder }));
    holderRef.current = holder;
    return () => {
      holderRef.current = null;
      holder.close();
    };
  }, []);

  useEffect(() => {
    const ids = serving && shown !== "" ? shown.split(" ") : [];
    // A photo that left the list took its open image with it.
    if (wanted.current !== null && !shown.split(" ").includes(wanted.current.photoId)) wanted.current = null;
    const drop = () => holderRef.current?.show(listingId, []);
    const ask = () => {
      const holder = holderRef.current;
      if (holder === null) return;
      holder.show(listingId, ids);
      for (const photoId of ids) holder.request(photoId, "thumbnail");
      const last = wanted.current;
      if (last !== null && holder.get(last.photoId, last.variant) === null) holder.request(last.photoId, last.variant);
    };
    ask();
    window.addEventListener("pagehide", drop);
    window.addEventListener("pageshow", ask);
    return () => {
      window.removeEventListener("pagehide", drop);
      window.removeEventListener("pageshow", ask);
    };
  }, [listingId, shown, serving]);

  const imageOf = (photoId: string, variant: PhotoVariant): PhotoImageState | null => {
    if (!photoIds.includes(photoId)) return null;
    return serving ? (held?.holder.get(photoId, variant) ?? null) : UNAVAILABLE;
  };
  const want = useCallback((photoId: string, variant: PhotoVariant) => {
    wanted.current = { photoId, variant };
    holderRef.current?.request(photoId, variant);
  }, []);
  const forget = useCallback(() => {
    wanted.current = null;
  }, []);

  return { imageOf, want, forget, budgetUsed: photoIds.some((photoId) => imageOf(photoId, "thumbnail")?.kind === "budget") };
}
