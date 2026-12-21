import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingPhotoItem, ListingRevisionPhotos } from "../types";

import { photosModel, type PhotosReady } from "./photo-model";
import { phraseText } from "./revision-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const LIVING_ROOM: ListingPhotoItem = {
  photoId: "01JP000000000000000000000A",
  status: "RECEIVED",
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: "Phòng khách",
  capturedOn: "2026-12-21",
  photographerId: "01JS000000000000000000000S",
  photographerName: "Nguyễn Văn A",
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: null,
  sizeBytes: 4,
};
const KITCHEN: ListingPhotoItem = {
  ...LIVING_ROOM,
  photoId: "01JP000000000000000000000B",
  status: "AWAITING_CONTENT",
  spaceLabel: "KITCHEN",
  caption: null,
  capturedOn: "2026-10-22",
  photographerName: null,
  uploadDeadline: "2026-12-21T04:00:00Z",
};

const answered = (patch: Partial<ListingRevisionPhotos> = {}): ApiResult<ListingRevisionPhotos> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { revisionNo: 2, photos: [LIVING_ROOM, KITCHEN], consent: { interior: true, exterior: false }, limit: 20, mayUpload: true, ...patch },
});
const ready = (patch: Partial<ListingRevisionPhotos> = {}) => photosModel(answered(patch)) as PhotosReady;

describe("photosModel (listing-publish E06-S11, spec section 6, S11-AC-13)", () => {
  it("photoModel_items_tilesInOrder: one tile per photo in the read's order, numbered from 1, with its label, caption, day, photographer and status", () => {
    const tiles = ready().tiles.map((tile) => ({
      ...tile,
      labelKey: t(tile.labelKey),
      statusKey: t(tile.statusKey),
      photographer: phraseText(t, tile.photographer),
    }));
    expect(tiles).toEqual([
      {
        photoId: LIVING_ROOM.photoId,
        number: 1,
        labelKey: "Living room",
        caption: "Phòng khách",
        capturedOn: "Dec 21, 2026",
        photographer: "Photographer: Nguyễn Văn A",
        statusKey: "Received",
      },
      {
        photoId: KITCHEN.photoId,
        number: 2,
        labelKey: "Kitchen",
        caption: null,
        capturedOn: "Oct 22, 2026",
        photographer: "Photographer: A staff member",
        statusKey: "Waiting for the file",
      },
    ]);
  });

  it("photoModel_consent_summaryKeys: the inside and the outside each say whether their photos are allowed", () => {
    const summary = (interior: boolean, exterior: boolean) => {
      const model = ready({ consent: { interior, exterior } });
      return [...model.consentKeys.map((key) => t(key)), model.exteriorAllowed];
    };
    expect(summary(true, false)).toEqual(["Interior photos: allowed", "Exterior photos: not allowed", false]);
    expect(summary(true, true)).toEqual(["Interior photos: allowed", "Exterior photos: allowed", true]);
    expect(summary(false, false)).toEqual(["Interior photos: not allowed", "Exterior photos: not allowed", false]);
  });

  it("photoModel_countAndMayUpload: the count is of the photos listed, the limit and the answer to 'may add' are the server's", () => {
    const pick = ({ count, limit, mayUpload }: PhotosReady) => ({ count, limit, mayUpload });
    expect(pick(ready())).toEqual({ count: 2, limit: 20, mayUpload: true });
    expect(pick(ready({ photos: [], limit: 12, mayUpload: false }))).toEqual({ count: 0, limit: 12, mayUpload: false });
  });

  it("photoModel_failures_hiddenOrError: a session answer and the one 404 show nothing, any other failure asks to try again", () => {
    const http = (status: number): ApiResult<ListingRevisionPhotos> => ({ ok: false, kind: "http", status, fieldErrors: [] });
    expect([{ ok: false, kind: "signed-out" } as const, { ok: false, kind: "unavailable" } as const, http(404)].map((r) => photosModel(r).kind)).toEqual([
      "hidden",
      "hidden",
      "hidden",
    ]);
    expect([{ ok: false, kind: "network" } as const, http(500), http(403)].map((r) => photosModel(r).kind)).toEqual(["error", "error", "error"]);
  });
});
