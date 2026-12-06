import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingEarlierListings, ListingTakedownMarks } from "../types";

import { getListingEarlierListings, getListingTakedownMarks } from "./takedown-api";

/** A fake `callApi` that runs the request against a client recording each call, and answers `answer` as it is. */
function recording<T>(answer: ApiResult<T>) {
  const calls: { method: string; path: string; options: unknown }[] = [];
  const record = (method: string) => (path: string, options: unknown) => {
    calls.push({ method, path, options });
    return Promise.resolve();
  };
  const client = { GET: record("GET"), POST: record("POST"), PUT: record("PUT") };
  const callApi = vi.fn(async (run: (c: never) => unknown) => {
    await run(client as never);
    return answer as never;
  });
  return { calls, callApi };
}

const LISTING_ID = "01JG000000000000000000000L";

const MARKS: ApiResult<ListingTakedownMarks> = {
  ok: true,
  status: 200,
  replayed: false,
  data: {
    count: 1,
    detailsShown: true,
    marks: [
      { listingCode: "TD-7K2M-9QXP", reasonGroup: "COMPLAINT", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", takenDownByName: null },
    ],
  },
};

const EARLIER: ApiResult<ListingEarlierListings> = {
  ok: true,
  status: 200,
  replayed: false,
  data: {
    earlier: [
      {
        code: "TD-7K2M-9QXP",
        unitCode: null,
        state: "ARCHIVED",
        archive: { reasonGroup: "AGREEMENT_ENDED", archivedAt: null },
        takedowns: [
          {
            reasonGroup: "COMPLAINT",
            note: "Hàng xóm phản ánh.",
            takenDownAt: "2026-11-29T09:00:00Z",
            takenDownByName: "Staff name",
            reinstated: false,
            markHandled: false,
          },
        ],
        moreTakedowns: false,
      },
    ],
    hasMoreEarlier: false,
    otherUnits: [],
    hasMoreOtherUnits: false,
  },
};

describe("takedown reads (listing-publish E06-S9, spec sections 4.3, 4.4 and 6)", () => {
  it("takedownApi_marksRead_getOnItsPathOnce: the marks read sends GET on its schema path once with the listing id and no body, and answers as it came", async () => {
    const read = recording(MARKS);
    expect(await getListingTakedownMarks(LISTING_ID, { callApi: read.callApi as never })).toBe(MARKS);
    expect(read.callApi).toHaveBeenCalledTimes(1);
    expect(read.calls).toStrictEqual([
      { method: "GET", path: "/api/v1/staff/listings/{listingId}/takedown-marks", options: { params: { path: { listingId: LISTING_ID } } } },
    ]);
  });

  it("takedownApi_earlierListingsRead_getOnItsPathOnce: the earlier-listings read sends GET on its schema path once with the listing id, no query and no body, and answers as it came", async () => {
    const read = recording(EARLIER);
    expect(await getListingEarlierListings(LISTING_ID, { callApi: read.callApi as never })).toBe(EARLIER);
    expect(read.callApi).toHaveBeenCalledTimes(1);
    expect(read.calls).toStrictEqual([
      { method: "GET", path: "/api/v1/staff/listings/{listingId}/earlier-listings", options: { params: { path: { listingId: LISTING_ID } } } },
    ]);
  });

  it("takedownApi_failure_passedThrough: a refusal and no answer come back as they are", async () => {
    const refusal: ApiResult<ListingEarlierListings> = { ok: false, kind: "http", status: 403, code: "FORBIDDEN", fieldErrors: [] };
    const earlier = recording(refusal);
    expect(await getListingEarlierListings(LISTING_ID, { callApi: earlier.callApi as never })).toBe(refusal);

    const network: ApiResult<ListingTakedownMarks> = { ok: false, kind: "network" };
    const marks = recording(network);
    expect(await getListingTakedownMarks(LISTING_ID, { callApi: marks.callApi as never })).toBe(network);
  });
});
