/** What "Cover and order" holds: every photo of the Draft in the wanted order, and its cover, or none yet. */
export type ArrangementValues = { photoIds: string[]; coverPhotoId: string | null };

/**
 * The values with the photo one place up or down (listing-publish US-3 AC-4). It changes places with its neighbour only,
 * and the cover stays the photo it was; at the end of the list, and for a photo it does not hold, nothing changes.
 */
export function movePhoto(values: ArrangementValues, photoId: string, direction: "up" | "down"): ArrangementValues {
  const from = values.photoIds.indexOf(photoId);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= values.photoIds.length) return values;
  const photoIds = [...values.photoIds];
  photoIds[from] = photoIds[to];
  photoIds[to] = photoId;
  return { ...values, photoIds };
}
