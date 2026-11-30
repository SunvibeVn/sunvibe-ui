import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingArchive } from "../types";

import { type ArchiveModel, archiveModel } from "./archive-model";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const UNARCHIVED: ListingArchive = {
  archived: false,
  reasonGroup: null,
  note: null,
  archivedAt: null,
  bySystem: null,
  stateBefore: null,
  viewerMayArchive: true,
};

const ok = (data: ListingArchive): ApiResult<ListingArchive> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingArchive> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

/** What an archived model says: its sentences with their times as given, the group's label and the note. */
function said(model: ArchiveModel) {
  if (model.kind !== "archived") throw new Error(`expected archived, got ${model.kind}`);
  return {
    sentences: model.sentences.map((line) => (line.time === undefined ? t(line.key) : t(line.key, { time: line.time }))),
    group: model.groupKey === null ? null : t(model.groupKey),
    note: model.note,
  };
}

describe("archive model (listing-publish E06-S9, spec section 6, E06S9-D4, D12, D14, SU-1)", () => {
  it("archiveModel_byPerson_groupTimeAndNote: a person's stored archive says it is archived, when, why and the note as given", () => {
    const model = archiveModel(
      ok({
        archived: true,
        reasonGroup: "CREATED_IN_ERROR",
        note: "Nhập hai lần.\n<b>x</b>",
        archivedAt: "2026-11-30T03:12:00Z",
        bySystem: false,
        stateBefore: "URGENTLY_UNPUBLISHED",
        viewerMayArchive: false,
      }),
    );
    expect(said(model)).toEqual({
      sentences: ["This listing is archived.", "Archived on 2026-11-30T03:12:00Z."],
      group: "Created in error or a duplicate",
      note: "Nhập hai lần.\n<b>x</b>",
    });
    // A person's archive without a note says no note.
    expect(said(archiveModel(ok({ ...UNARCHIVED, archived: true, reasonGroup: "OTHER", archivedAt: "2026-11-30T03:12:00Z", bySystem: false, stateBefore: "PUBLISHED", viewerMayArchive: false }))).note).toBeNull();
  });

  it("archiveModel_bySystem_endAndStoredTime: the system's stored archive says the agreement ended and when it was stored; no group line and no note", () => {
    const stored = archiveModel(
      ok({ archived: true, reasonGroup: "AGREEMENT_ENDED", note: null, archivedAt: "2026-11-30T04:00:00Z", bySystem: true, stateBefore: "PUBLISHED", viewerMayArchive: false }),
    );
    expect(said(stored)).toEqual({
      sentences: ["Archived with the end of its agreement.", "Stored as archived on 2026-11-30T04:00:00Z."],
      group: null,
      note: null,
    });
  });

  it("archiveModel_effectiveOnly_firstSentenceNoTime: an agreement that ended before the archive was stored says the first sentence alone, with no time", () => {
    const effective = archiveModel(ok({ archived: true, reasonGroup: "AGREEMENT_ENDED", note: null, archivedAt: null, bySystem: true, stateBefore: null, viewerMayArchive: false }));
    expect(said(effective)).toEqual({ sentences: ["Archived with the end of its agreement."], group: null, note: null });
  });

  it("archiveModel_noGroup_sentenceAlone: an archive with no group (stored without a record, or E05 answers no standing) says 'This listing is archived.' alone", () => {
    const bare = archiveModel(ok({ ...UNARCHIVED, archived: true, viewerMayArchive: false }));
    expect(said(bare)).toEqual({ sentences: ["This listing is archived."], group: null, note: null });
  });

  it("archiveModel_unarchived_mayArchiveHint: an unarchived listing offers the archive only with the read's hint", () => {
    expect(archiveModel(ok(UNARCHIVED))).toEqual({ kind: "unarchived", mayArchive: true });
    expect(archiveModel(ok({ ...UNARCHIVED, viewerMayArchive: false }))).toEqual({ kind: "unarchived", mayArchive: false });
  });

  it("archiveModel_failures_noneOrError: loading before an answer; nothing for the one 404 and a session answer; an error for anything else", () => {
    expect(archiveModel(null)).toEqual({ kind: "loading" });
    expect(archiveModel(http(404, "NOT_FOUND"))).toEqual({ kind: "none" });
    for (const result of [{ ok: false, kind: "signed-out" }, { ok: false, kind: "unavailable" }] as ApiResult<ListingArchive>[]) {
      expect(archiveModel(result)).toEqual({ kind: "none" });
    }
    for (const result of [http(500, "INTERNAL_ERROR"), http(403, "FORBIDDEN"), { ok: false, kind: "network" } as ApiResult<ListingArchive>]) {
      expect(archiveModel(result)).toEqual({ kind: "error" });
    }
  });
});
