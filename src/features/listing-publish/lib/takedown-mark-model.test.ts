import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingTakedownMark, ListingTakedownMarks } from "../types";

import { phraseText } from "./revision-text";
import { takedownMarkModel } from "./takedown-mark-model";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const MARK: ListingTakedownMark = {
  listingCode: "TD-7K2M-9QXP",
  reasonGroup: "COMPLAINT",
  note: "Hàng xóm phản ánh.\n<i>x</i>",
  takenDownAt: "2026-11-29T09:00:00Z",
  takenDownByName: "Lê Văn Bình",
};

const ok = (data: ListingTakedownMarks): ApiResult<ListingTakedownMarks> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<ListingTakedownMarks> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

describe("takedown mark model (listing-publish E06-S9, spec section 6, US-1 AC-6, E06S9-D10, D14, SU-5)", () => {
  it("takedownMarkModel_zero_nothing: no mark shows nothing, whether or not the viewer may read details", () => {
    expect(takedownMarkModel(ok({ count: 0, detailsShown: false, marks: [] }))).toEqual({ kind: "none" });
    expect(takedownMarkModel(ok({ count: 0, detailsShown: true, marks: [] }))).toEqual({ kind: "none" });
  });

  it("takedownMarkModel_saleCount_sentenceOnly: a viewer without details (the Sale) reads the one sentence, whatever the count", () => {
    for (const count of [1, 3]) {
      const model = takedownMarkModel(ok({ count, detailsShown: false, marks: [] }));
      if (model.kind !== "sale") throw new Error(`expected sale, got ${model.kind}`);
      expect(t(model.sentenceKey)).toBe(
        "An earlier listing of this unit was archived while urgently unpublished. A reviewer must record how it was handled before any revision of this listing is approved.",
      );
    }
  });

  it("takedownMarkModel_details_oneLinePerMarkInOrder: a reviewer or a manager reads one line per mark, in the read's order: code, group, note, time and who", () => {
    const second: ListingTakedownMark = { ...MARK, listingCode: "TD-8P2Q-R4ST", reasonGroup: "SUSPECTED_FRAUD", note: "Ảnh lấy từ tin khác.", takenDownAt: "2026-11-29T10:00:00Z" };
    const model = takedownMarkModel(ok({ count: 2, detailsShown: true, marks: [MARK, second] }));
    if (model.kind !== "details") throw new Error(`expected details, got ${model.kind}`);
    expect(model.count).toBe(2);
    expect(model.lines.map(({ reasonKey, by, ...line }) => ({ ...line, reason: t(reasonKey), by: phraseText(t, by) }))).toEqual([
      { code: "TD-7K2M-9QXP", reason: "Complaint", note: "Hàng xóm phản ánh.\n<i>x</i>", takenDownAt: "2026-11-29T09:00:00Z", by: "by Lê Văn Bình" },
      { code: "TD-8P2Q-R4ST", reason: "Suspected fraud", note: "Ảnh lấy từ tin khác.", takenDownAt: "2026-11-29T10:00:00Z", by: "by Lê Văn Bình" },
    ]);
  });

  it("takedownMarkModel_actorWithoutName_byStaffMember: a mark whose actor the directory names nobody reads 'by a staff member', never an id", () => {
    const model = takedownMarkModel(ok({ count: 1, detailsShown: true, marks: [{ ...MARK, takenDownByName: null }] }));
    if (model.kind !== "details") throw new Error(`expected details, got ${model.kind}`);
    expect(phraseText(t, model.lines[0]!.by)).toBe("by a staff member");
  });

  it("takedownMarkModel_failures_noneOrError: loading before an answer; nothing for the one 404 and a session answer; an error for anything else", () => {
    expect(takedownMarkModel(null)).toEqual({ kind: "loading" });
    expect(takedownMarkModel(http(404, "NOT_FOUND"))).toEqual({ kind: "none" });
    for (const result of [{ ok: false, kind: "signed-out" }, { ok: false, kind: "unavailable" }] as ApiResult<ListingTakedownMarks>[]) {
      expect(takedownMarkModel(result)).toEqual({ kind: "none" });
    }
    for (const result of [http(500, "INTERNAL_ERROR"), http(403, "FORBIDDEN"), { ok: false, kind: "network" } as ApiResult<ListingTakedownMarks>]) {
      expect(takedownMarkModel(result)).toEqual({ kind: "error" });
    }
  });
});
