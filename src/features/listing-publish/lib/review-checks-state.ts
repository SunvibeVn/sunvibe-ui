import type { PhotoListRead } from "./photo-model";
import type { ReviewReady } from "./revision-review-model";
import type { TakedownMarkModel } from "./takedown-mark-model";

/**
 * What the checks of an approval are about, as the review page shows it, for one comparison before and after a re-read in
 * place (SV-485): the data version, the terms match and the agreement; the takedown marks; the photos. Null while a list
 * is still being read.
 */
export type CheckedState = { review: string; marks: string | null; photos: string | null };

export function checkedStateOf(model: ReviewReady, marks: TakedownMarkModel, photos: PhotoListRead["model"]): CheckedState {
  return {
    review: JSON.stringify([model.dataVersion, model.termsMatch, model.agreement]),
    marks: marks.kind === "loading" ? null : JSON.stringify(marks),
    // Not whether uploads or images are on now: that says nothing about the photos.
    photos:
      photos === null ? null : JSON.stringify(photos.kind === "ready" ? [photos.tiles, photos.consentKeys, photos.advertisingAllowed] : photos.kind),
  };
}

/** Whether anything the checks are about is in another state than before; what is still being read says nothing yet. */
export function checkedStateChanged(before: CheckedState, now: CheckedState): boolean {
  return now.review !== before.review || (["marks", "photos"] as const).some((part) => now[part] !== null && now[part] !== before[part]);
}
