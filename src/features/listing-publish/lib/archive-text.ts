import type { ListingArchive, ListingArchiveRequest } from "../types";

import type { ListingKey } from "./revision-text";

type ArchiveGroupCode = NonNullable<ListingArchive["reasonGroup"]>;
type PersonGroupCode = ListingArchiveRequest["reasonGroup"];

// Codes of archiving (listing-publish E06-S9, spec section 6, E06S9-D3, E06S9-P11) to the keys of
// `ListingPublish.archive`: every text is English (G2 D-48). `Record` over the generated union: a code without a key
// fails typecheck. A code this UI does not know reads `stops.unknown`, so it is shown and never dropped (E06S1-P9).

const GROUP_KEYS: Record<ArchiveGroupCode, ListingKey> = {
  UNIT_LET: "archive.groups.UNIT_LET",
  CREATED_IN_ERROR: "archive.groups.CREATED_IN_ERROR",
  ADVERTISING_ENDED: "archive.groups.ADVERTISING_ENDED",
  OTHER: "archive.groups.OTHER",
  AGREEMENT_ENDED: "archive.groups.AGREEMENT_ENDED",
};

/** The four groups a person archives with, in the dialog's order; the system's `AGREEMENT_ENDED` is never sent. */
export const PERSON_ARCHIVE_GROUPS: readonly PersonGroupCode[] = ["UNIT_LET", "CREATED_IN_ERROR", "ADVERTISING_ENDED", "OTHER"];

/** An archive's reason group as the section and the dialog say it: "The unit is let". */
export function archiveGroupKey(code: string): ListingKey {
  return Object.hasOwn(GROUP_KEYS, code) ? (GROUP_KEYS[code as ArchiveGroupCode] as ListingKey) : "stops.unknown";
}
