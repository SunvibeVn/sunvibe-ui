import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingPhotoItem, ListingRevisionPhotos } from "../types";

import { checkingIds, photosModel, type PhotosReady } from "./photo-model";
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
  cover: false,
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
  data: {
    revisionNo: 2,
    photos: [LIVING_ROOM, KITCHEN],
    consent: { interior: true, exterior: false, advertisingAllowed: true },
    limit: 20,
    mayUpload: true,
    intakePaused: false,
    servingEnabled: true,
    ...patch,
  },
});
const ready = (patch: Partial<ListingRevisionPhotos> = {}) => photosModel(answered(patch)) as PhotosReady;

describe("photosModel (listing-publish E06-S11, spec section 6, S11-AC-13)", () => {
  it("photoModel_items_tilesInOrder: one tile per photo in the read's order, numbered from 1, with its label, caption, day, photographer, status and note", () => {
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
        noteKey: "photos.notes.checking",
        cover: false,
        notCovered: false,
        hasContent: true,
        showable: false,
      },
      {
        photoId: KITCHEN.photoId,
        number: 2,
        labelKey: "Kitchen",
        caption: null,
        capturedOn: "Oct 22, 2026",
        photographer: "Photographer: A staff member",
        statusKey: "Waiting for the file",
        noteKey: null,
        cover: false,
        notCovered: false,
        hasContent: false,
        showable: false,
      },
    ]);
    expect(ready().checking).toBe(true);
  });

  it("photoModel_consent_summaryKeys: the inside and the outside each say whether their photos are allowed", () => {
    const summary = (interior: boolean, exterior: boolean) => {
      const model = ready({ consent: { interior, exterior, advertisingAllowed: true } });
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

describe("photosModel and the check of the files (listing-publish E06-S12, spec section 6, S12-AC-14, S12-AC-17)", () => {
  const photo = (status: ListingPhotoItem["status"], last: string, patch: Partial<ListingPhotoItem> = {}): ListingPhotoItem => ({
    ...LIVING_ROOM,
    photoId: `01JP00000000000000000000${last}`,
    status,
    ...patch,
  });

  it("photoModel_tiles_carryTheirNote: each tile holds the sentence under its badge, or none", () => {
    const photos = [
      photo("RECEIVED", "A1"),
      photo("RECEIVED", "A2", { processingDelayed: true }),
      photo("READY", "A3"),
      photo("REJECTED", "A4", { rejectionReason: "ANIMATED" }),
      photo("FAILED", "A5"),
      photo("AWAITING_CONTENT", "A6"),
    ];
    expect(ready({ photos }).tiles.map(({ noteKey }) => noteKey)).toEqual([
      "photos.notes.checking",
      "photos.notes.delayed",
      null,
      "photos.rejections.ANIMATED",
      "photos.notes.failed",
      null,
    ]);
  });

  it("photoModel_checking_onlyWhileReceived: a photo is being checked while it is received and no longer, and the ids name exactly those photos", () => {
    const done = [photo("READY", "B1"), photo("REJECTED", "B2", { rejectionReason: "UNREADABLE" }), photo("FAILED", "B3"), photo("AWAITING_CONTENT", "B4")];
    expect([ready({ photos: [] }).checking, ready({ photos: done }).checking]).toEqual([false, false]);
    expect([checkingIds([]), checkingIds(done)]).toEqual(["", ""]);

    const some = [photo("RECEIVED", "C1"), ...done, photo("RECEIVED", "C2", { processingDelayed: true })];
    expect(ready({ photos: some }).checking).toBe(true);
    expect(checkingIds(some)).toBe(`${some[0].photoId} ${some[5].photoId}`);
  });

  it("photoModel_finishedPhotos_countedAmongTwenty: ready, refused and failed photos keep their place among the twenty until they are removed", () => {
    const statuses = ["READY", "REJECTED", "FAILED", "RECEIVED", "AWAITING_CONTENT"] as const;
    const photos = Array.from({ length: 20 }, (_, index) => photo(statuses[index % 5], String(index + 10)));
    const { count, limit, mayUpload, tiles } = ready({ photos, mayUpload: false });
    expect({ count, limit, mayUpload, tiles: tiles.length }).toEqual({ count: 20, limit: 20, mayUpload: false, tiles: 20 });
  });
});

describe("photosModel and the images, the cover and the consent now (listing-publish E06-S13, spec section 6, S13-AC-9, AC-19)", () => {
  const photo = (spaceLabel: ListingPhotoItem["spaceLabel"], patch: Partial<ListingPhotoItem> = {}): ListingPhotoItem => ({
    ...LIVING_ROOM,
    photoId: `photo-${spaceLabel}`,
    spaceLabel,
    ...patch,
  });
  const PHOTOS = [photo("LIVING_ROOM"), photo("EXTERIOR"), photo("COMMON_AREA")];
  const marks = (consent: ListingRevisionPhotos["consent"]) => ready({ photos: PHOTOS, consent }).tiles.map(({ notCovered }) => notCovered);

  it("photoModel_notCovered_byConsentAndLabel: without the interior consent no photo is covered; an exterior photo also needs the exterior consent", () => {
    expect(marks({ interior: true, exterior: true, advertisingAllowed: true })).toEqual([false, false, false]);
    expect(marks({ interior: true, exterior: false, advertisingAllowed: true })).toEqual([false, true, false]);
    expect(marks({ interior: false, exterior: true, advertisingAllowed: true })).toEqual([true, true, true]);
    expect(marks({ interior: false, exterior: false, advertisingAllowed: true })).toEqual([true, true, true]);
  });

  it("photoModel_rightOff_noTileNotCovered: a unit that may not be advertised says so once for the section, so no tile carries the mark; the two switches are the server's answer", () => {
    expect(marks({ interior: false, exterior: false, advertisingAllowed: false })).toEqual([false, false, false]);
    const flags = ({ advertisingAllowed, intakePaused, servingEnabled }: PhotosReady) => [advertisingAllowed, intakePaused, servingEnabled];
    expect(flags(ready({ consent: { interior: false, exterior: false, advertisingAllowed: false }, intakePaused: true, servingEnabled: false }))).toEqual([false, true, false]);
    expect(flags(ready())).toEqual([true, false, true]);
  });

  it("photoModel_eachStatus_showableOnlyWhenReady: only a READY photo has an image, every photo but one waiting for its file has its file, and the cover is the one the read names", () => {
    const statuses: ListingPhotoItem["status"][] = ["AWAITING_CONTENT", "RECEIVED", "READY", "REJECTED", "FAILED"];
    const { tiles } = ready({ photos: statuses.map((status, index) => photo("KITCHEN", { photoId: status, status, cover: index === 2 })) });
    expect(tiles.map(({ photoId, showable, hasContent, cover }) => [photoId, showable, hasContent, cover])).toEqual([
      ["AWAITING_CONTENT", false, false, false],
      ["RECEIVED", false, true, false],
      ["READY", true, true, true],
      ["REJECTED", false, true, false],
      ["FAILED", false, true, false],
    ]);
  });
});
