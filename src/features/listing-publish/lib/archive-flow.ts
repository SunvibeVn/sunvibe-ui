import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { archiveSchema } from "../schemas/archive.schema";
import type { ListingArchiveRequest, ListingStateChange } from "../types";

import { archiveRequestBody, type ArchiveValues } from "./archive-form";
import { type FieldErrors, fieldErrorsOf } from "./form-state";
import type { ListingKey } from "./revision-text";

/**
 * An archive's outcome (listing-publish US-9 AC-2, spec section 6, E06S9-D7, D14): `done`; `fields` with each field's
 * problem, found by the form's schema before any request or answered by a 400 entry; `sentence` for a 403, a 404 and a
 * 409 `LISTING_ARCHIVED`, which close the dialog with their one sentence and read the page again; `reread` for a 409
 * `CONCURRENT_MODIFICATION`, which keeps the values, reads the page again and asks to send again on the new version;
 * `failed` for anything else, the values kept; `silent` for a session answer, which shows nothing.
 */
export type ArchiveOutcome =
  | { kind: "done" }
  | { kind: "fields"; fieldErrors: FieldErrors }
  | { kind: "sentence"; sentenceKey: ListingKey }
  | { kind: "reread"; sentenceKey: ListingKey }
  | { kind: "failed"; sentenceKey: ListingKey }
  | { kind: "silent" };

export type ArchiveFlowDeps = { archive(listingId: string, body: ListingArchiveRequest): Promise<ApiResult<ListingStateChange>> };

/** The 400 entries the dialog shows under their field; the server's fixed message is never shown. */
const FIELD_ENTRIES = ["reasonGroup", "note"] as const;

const CONCURRENT: ArchiveOutcome = { kind: "reread", sentenceKey: "archive.answers.concurrent" };
const FAILED: ArchiveOutcome = { kind: "failed", sentenceKey: "archive.answers.failed" };

/** The answer of the archive, read by status, `code` and the entries' fields, never by message (ADR-010). */
export function archiveOutcomeOf(result: ApiResult<ListingStateChange>): ArchiveOutcome {
  if (result.ok) return { kind: "done" };
  if (result.kind === "signed-out" || result.kind === "unavailable") return { kind: "silent" };
  if (result.kind === "network") return FAILED;
  switch (result.status) {
    case 400: {
      const fieldErrors: FieldErrors = {};
      for (const { field } of result.fieldErrors) {
        if ((FIELD_ENTRIES as readonly string[]).includes(field)) fieldErrors[field] = field;
      }
      if (Object.keys(fieldErrors).length > 0) return { kind: "fields", fieldErrors };
      return result.fieldErrors.some((entry) => entry.field === "dataVersion") ? CONCURRENT : FAILED;
    }
    case 403:
      return { kind: "sentence", sentenceKey: "archive.answers.forbidden" };
    case 404:
      return { kind: "sentence", sentenceKey: "archive.answers.notFound" };
    case 409:
      if (result.code === "LISTING_ARCHIVED") return { kind: "sentence", sentenceKey: "archive.answers.archived" };
      return result.code === "CONCURRENT_MODIFICATION" ? CONCURRENT : FAILED;
    default:
      return FAILED;
  }
}

/**
 * Archives a listing once (listing-publish US-9 AC-2, E06S9-D3): the values are checked with the form's schema first and
 * nothing is sent when it refuses them; else one POST with the data version the page read, the group and the note as
 * typed, or none when it is blank. A busy server and an outcome nobody knows are read by `runWrite` (SV-523). The server
 * decides who may archive and from which state.
 */
export async function runArchive(
  deps: ArchiveFlowDeps,
  input: { listingId: string; values: ArchiveValues; dataVersion: number },
): Promise<ArchiveOutcome | UnsureOutcome> {
  const parsed = archiveSchema.safeParse(input.values);
  if (!parsed.success) return { kind: "fields", fieldErrors: fieldErrorsOf(parsed.error) };
  return runWrite(() => deps.archive(input.listingId, archiveRequestBody(parsed.data, input.dataVersion)), archiveOutcomeOf);
}
