import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingPhotoArrangementRequest, ListingPhotoCreateRequest, ListingPhotoItem, ListingRevisionPhotos } from "../types";

import { arrangeListingPhotos, createListingPhoto, getListingPhotographers, getListingRevisionPhotos, removeListingPhoto } from "./photo-api";

/** A fake `callApi` that runs the request against a client recording each call, and answers `answer` as it is. */
function recording<T>(answer: ApiResult<T>) {
  const calls: { method: string; path: string; options: unknown }[] = [];
  const record = (method: string) => (path: string, options: unknown) => {
    calls.push({ method, path, options });
    return Promise.resolve();
  };
  const client = { GET: record("GET"), POST: record("POST"), PUT: record("PUT"), DELETE: record("DELETE") };
  const callApi = vi.fn(async (run: (c: never) => unknown) => {
    await run(client as never);
    return answer as never;
  });
  return { calls, callApi, deps: { callApi: callApi as never } };
}

const LISTING_ID = "01JG000000000000000000000L";
const PHOTO_ID = "01JP000000000000000000000P";
const SALE_ID = "01JS000000000000000000000S";

const BODY: ListingPhotoCreateRequest = {
  uploadKey: "01J00000000000000000000001",
  photographerId: SALE_ID,
  capturedOn: "2026-12-21",
  spaceLabel: "LIVING_ROOM",
  caption: "Phòng khách",
  takenAtUnit: true,
  unitUnoccupied: true,
  takenWhilePermitted: true,
  sizeBytes: 4,
  contentSha256: "ab".repeat(32),
};

const WAITING: ListingPhotoItem = {
  photoId: PHOTO_ID,
  status: "AWAITING_CONTENT",
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: "Phòng khách",
  capturedOn: "2026-12-21",
  photographerId: SALE_ID,
  photographerName: "Nguyễn Văn A",
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: "2026-12-21T04:00:00Z",
  sizeBytes: 4,
  cover: false,
};

const answered = <T>(data: T, status = 200): ApiResult<T> => ({ ok: true, status, replayed: false, data });

describe("photo calls (listing-publish E06-S11, spec sections 4 and 6)", () => {
  it("photoApi_eachCall_pathMethodBody: create, removal, the revision's photos and the photographers each send one request on their schema path, the create with exactly the body given, and answer as it came", async () => {
    const created = answered(WAITING, 201);
    const create = recording(created);
    expect(await createListingPhoto(LISTING_ID, 2, BODY, create.deps)).toBe(created);
    expect(create.callApi).toHaveBeenCalledTimes(1);
    expect(create.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos",
        options: { params: { path: { listingId: LISTING_ID, revisionNo: "2" } }, body: BODY },
      },
    ]);

    const removed = answered(undefined, 204);
    const remove = recording(removed);
    expect(await removeListingPhoto(LISTING_ID, 2, PHOTO_ID, remove.deps)).toBe(removed);
    expect(remove.callApi).toHaveBeenCalledTimes(1);
    expect(remove.calls).toStrictEqual([
      {
        method: "DELETE",
        path: "/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos/{photoId}",
        options: { params: { path: { listingId: LISTING_ID, revisionNo: "2", photoId: PHOTO_ID } } },
      },
    ]);

    const photos = answered<ListingRevisionPhotos>({
      revisionNo: 2,
      photos: [WAITING],
      consent: { interior: true, exterior: false, advertisingAllowed: true },
      limit: 20,
      mayUpload: true,
      intakePaused: false,
      servingEnabled: true,
    });
    const list = recording(photos);
    expect(await getListingRevisionPhotos(LISTING_ID, 2, list.deps)).toBe(photos);
    expect(list.callApi).toHaveBeenCalledTimes(1);
    expect(list.calls).toStrictEqual([
      {
        method: "GET",
        path: "/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos",
        options: { params: { path: { listingId: LISTING_ID, revisionNo: "2" } } },
      },
    ]);

    const staff = answered({ items: [{ userId: SALE_ID, displayName: "Nguyễn Văn A" }] });
    const photographers = recording(staff);
    expect(await getListingPhotographers(LISTING_ID, photographers.deps)).toBe(staff);
    expect(photographers.callApi).toHaveBeenCalledTimes(1);
    expect(photographers.calls).toStrictEqual([
      {
        method: "GET",
        path: "/api/v1/staff/listings/{listingId}/photographers",
        options: { params: { path: { listingId: LISTING_ID } } },
      },
    ]);
  });

  it("photoApi_arrange_putsOrderAndCover: one PUT on the arrangement's path with the whole list in its order and the cover, or null for none, and the answer as it came (listing-publish E06-S13, S13-AC-1)", async () => {
    const other = "01JP000000000000000000000Q";
    const bodies: ListingPhotoArrangementRequest[] = [
      { photoIds: [other, PHOTO_ID], coverPhotoId: PHOTO_ID },
      { photoIds: [PHOTO_ID, other], coverPhotoId: null },
    ];
    for (const body of bodies) {
      const saved = answered(undefined, 204);
      const arrange = recording(saved);
      expect(await arrangeListingPhotos(LISTING_ID, 2, body, arrange.deps)).toBe(saved);
      expect(arrange.callApi).toHaveBeenCalledTimes(1);
      expect(arrange.calls).toStrictEqual([
        {
          method: "PUT",
          path: "/api/v1/staff/listings/{listingId}/revisions/{revisionNo}/photos/arrangement",
          options: { params: { path: { listingId: LISTING_ID, revisionNo: "2" } }, body },
        },
      ]);
    }
  });

  it("photoApi_remove_breaksRulesOnlyWhenTrue: a removal sends breaksRules only when the photo breaks the photo rules; any other one is the request it always was (listing-publish E06-S13, S13-AC-6)", async () => {
    const path = { listingId: LISTING_ID, revisionNo: "2", photoId: PHOTO_ID };
    const paramsOf = async (options?: { breaksRules?: boolean }) => {
      const remove = recording(answered(undefined, 204));
      await removeListingPhoto(LISTING_ID, 2, PHOTO_ID, remove.deps, options);
      return remove.calls.map((call) => call.options);
    };
    expect(await paramsOf({ breaksRules: true })).toStrictEqual([{ params: { path, query: { breaksRules: true } } }]);
    for (const options of [undefined, {}, { breaksRules: false }]) {
      expect(await paramsOf(options)).toStrictEqual([{ params: { path } }]);
    }
  });

  it("photoApi_errorAnswer_codeAndFields: a refusal keeps its code and its entries, and a lost answer stays a network failure", async () => {
    const refusal: ApiResult<ListingPhotoItem> = {
      ok: false,
      kind: "http",
      status: 422,
      code: "PHOTO_DETAILS_REFUSED",
      fieldErrors: [
        { field: "capturedOn.TOO_EARLY", message: "x" },
        { field: "caption.LINK", message: "x" },
      ],
    };
    expect(await createListingPhoto(LISTING_ID, 2, BODY, recording(refusal).deps)).toBe(refusal);

    const running: ApiResult<undefined> = { ok: false, kind: "http", status: 409, code: "MEDIA_UPLOAD_IN_PROGRESS", fieldErrors: [] };
    expect(await removeListingPhoto(LISTING_ID, 2, PHOTO_ID, recording(running).deps)).toBe(running);

    const network: ApiResult<ListingRevisionPhotos> = { ok: false, kind: "network" };
    expect(await getListingRevisionPhotos(LISTING_ID, 2, recording(network).deps)).toBe(network);
  });
});
