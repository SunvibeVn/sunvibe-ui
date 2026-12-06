import type { ApiResult } from "@/features/auth/client";

import type { ListingArchive } from "../types";

import { archiveGroupKey } from "./archive-text";
import type { ListingKey } from "./revision-text";

/** One sentence of an archived listing; `time` is the instant the section formats into it. */
export type ArchiveSentence = { key: ListingKey; time?: string };

/**
 * "Archive" on the listing page (listing-publish US-9 AC-2, AC-3, spec section 6, E06S9-D4, D12, D14). `none`: the one
 * 404 or a session answer, which show nothing; `archived`: the sentences of the read's answer, the group's label of a
 * person's archive and its private note as text; `unarchived`: whether the viewer is offered the archive. The hint is a
 * hint: the server decides the command.
 */
export type ArchiveModel =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "error" }
  | { kind: "archived"; sentences: ArchiveSentence[]; groupKey: ListingKey | null; note: string | null }
  | { kind: "unarchived"; mayArchive: boolean };

/** The sentence and, when the read answers one, the time sentence: an archive's time is the time it was stored. */
function withTime(first: ListingKey, timeKey: ListingKey, archivedAt: string | null): ArchiveSentence[] {
  return archivedAt === null ? [{ key: first }] : [{ key: first }, { key: timeKey, time: archivedAt }];
}

/**
 * The section's model from the archive read; null while it has not answered. Of the read's five answers (E06S9-D12): a
 * person's archive says it is archived, when, why and its note; the system's says the agreement ended and, once stored,
 * when it was stored; an archive whose group nobody recorded says "This listing is archived." alone.
 */
export function archiveModel(result: ApiResult<ListingArchive> | null): ArchiveModel {
  if (result === null) return { kind: "loading" };
  if (result.ok) {
    const archive = result.data;
    if (!archive.archived) return { kind: "unarchived", mayArchive: archive.viewerMayArchive };
    if (archive.reasonGroup === null) return { kind: "archived", sentences: [{ key: "archive.archived" }], groupKey: null, note: null };
    if (archive.reasonGroup === "AGREEMENT_ENDED") {
      return { kind: "archived", sentences: withTime("archive.bySystem", "archive.storedOn", archive.archivedAt), groupKey: null, note: null };
    }
    return {
      kind: "archived",
      sentences: withTime("archive.archived", "archive.archivedOn", archive.archivedAt),
      groupKey: archiveGroupKey(archive.reasonGroup),
      note: archive.note,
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
