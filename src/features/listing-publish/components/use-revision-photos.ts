"use client";

import { useEffect, useLayoutEffect, useState } from "react";

import { type PhotoListRead, photosModel } from "../lib/photo-model";
import { getListingRevisionPhotos } from "../services/photo-api";

/** What the last answers left on screen, and the revision they are of. */
type Shown = Omit<PhotoListRead, "onRetry"> & { of: string };

const NOTHING: Shown = { of: "", model: null, outdated: false, retry: "none" };

/**
 * The photo list of a revision where it is only shown (listing-publish E06-S13, spec section 6, E06S13-P14): the review
 * page, the live difference and a decision. It is read once, again when `refresh` moves and on "Try again", which reads
 * this list alone; with no revision (null) nothing is read. What is shown stays until the next answer: a later read that
 * fails keeps the list and says that it may be out of date, and only the last read counts.
 */
export function useRevisionPhotos(listingId: string, revisionNo: number | null, refresh: number): PhotoListRead {
  const [shown, setShown] = useState<Shown>(NOTHING);
  /** Moves for "Try again". */
  const [attempt, setAttempt] = useState(0);
  const asked = revisionNo === null ? "none" : `${listingId}/${revisionNo}`;

  useEffect(() => {
    if (revisionNo === null) return;
    let dropped = false;
    void getListingRevisionPhotos(listingId, revisionNo).then((result) => {
      if (dropped) return;
      const next = photosModel(result);
      setShown((current) => {
        const before = current.of === asked ? current : NOTHING;
        if (next.kind !== "error") return { of: asked, model: next, outdated: false, retry: "none" };
        const kept = before.model?.kind === "ready" ? before.model : null;
        return { of: asked, model: kept ?? next, outdated: kept !== null, retry: before.retry === "running" ? "failedAgain" : before.retry };
      });
    });
    return () => {
      dropped = true;
    };
  }, [listingId, revisionNo, asked, refresh, attempt]);

  // Next keeps a route that was left hidden (Activity): the list does not stay in it.
  useLayoutEffect(() => () => setShown(NOTHING), []);

  const { model, outdated, retry } = shown.of === asked ? shown : NOTHING;
  const onRetry = () => {
    setShown((current) => (current.of === asked ? { ...current, retry: "running" } : current));
    setAttempt((count) => count + 1);
  };
  return { model, outdated, retry, onRetry };
}
