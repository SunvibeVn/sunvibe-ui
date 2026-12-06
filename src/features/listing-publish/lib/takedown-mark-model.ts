import type { ApiResult } from "@/features/auth/client";

import type { ListingTakedownMarks } from "../types";

import type { ListingKey, Phrase } from "./revision-text";
import { takedownReasonKey } from "./stop-text";

/** One open takedown mark: the earlier listing's code, the safety group, the private note, the time and who took it down. */
export type TakedownMarkLine = { code: string; reasonKey: ListingKey; note: string; takenDownAt: string; by: Phrase };

/**
 * "Takedown mark" (listing-publish US-1 AC-6, US-4 AC-2, spec section 6, E06S9-D10, D14). `none`: no mark, the one 404
 * or a session answer, which show nothing; `sale`: a viewer the read gives no details (the assigned Sale) reads one
 * sentence; `details`: a reviewer or a manager reads one line per mark, in the read's order. The notes are text only.
 */
export type TakedownMarkModel =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "error" }
  | { kind: "sale"; count: number; sentenceKey: ListingKey }
  | { kind: "details"; count: number; lines: TakedownMarkLine[] };

/** Who took a mark down: "by {name}", or "by a staff member" when the directory names nobody; never an id. */
export function takenDownBy(name: string | null): Phrase {
  return name === null ? { key: "takedownMarks.byStaff" } : { key: "takedownMarks.byName", values: { name } };
}

/** The section's model from the marks read; null while it has not answered. */
export function takedownMarkModel(result: ApiResult<ListingTakedownMarks> | null): TakedownMarkModel {
  if (result === null) return { kind: "loading" };
  if (result.ok) {
    const { count, detailsShown, marks } = result.data;
    if (count === 0) return { kind: "none" };
    if (!detailsShown) return { kind: "sale", count, sentenceKey: "takedownMarks.sale" };
    return {
      kind: "details",
      count,
      lines: marks.map((mark) => ({
        code: mark.listingCode,
        reasonKey: takedownReasonKey(mark.reasonGroup),
        note: mark.note,
        takenDownAt: mark.takenDownAt,
        by: takenDownBy(mark.takenDownByName),
      })),
    };
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "none" };
    case "network":
      return { kind: "error" };
    case "http":
      return result.status === 404 ? { kind: "none" } : { kind: "error" };
  }
}
