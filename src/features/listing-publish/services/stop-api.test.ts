import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingStateChange, ListingStops } from "../types";

import { getListingStops, pauseListing, reinstateListing, resumeListing, takeDownListing } from "./stop-api";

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

const STOPS: ApiResult<ListingStops> = {
  ok: true,
  status: 200,
  replayed: false,
  data: {
    listingId: LISTING_ID,
    state: "PAUSED",
    dataVersion: 8,
    pause: { reasonGroup: "CONTENT_EDIT", note: "Ảnh mới.", pausedAt: "2026-11-29T02:00:00Z" },
    takedown: null,
    liveRevisionNo: 1,
    approvedRevisionNo: null,
    viewerMayPause: false,
    viewerMayResume: true,
    viewerMayTakeDown: true,
    viewerMayReinstate: false,
    reinstateNotEligibleReasons: [],
  },
};

const changed = (state: ListingStateChange["state"], dataVersion: number, wentLiveRevisionNo: number | null = null): ApiResult<ListingStateChange> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, state, dataVersion, wentLiveRevisionNo },
});

describe("stop calls (listing-publish E06-S8, spec sections 4.1 to 4.5 and 6, SU-4)", () => {
  it("stopApi_stopsRead_getOnItsPathOnce: the controls read sends GET on its schema path once with the listing id and no body, and answers as it came", async () => {
    const read = recording(STOPS);
    expect(await getListingStops(LISTING_ID, { callApi: read.callApi as never })).toBe(STOPS);
    expect(read.callApi).toHaveBeenCalledTimes(1);
    expect(read.calls).toStrictEqual([
      { method: "GET", path: "/api/v1/staff/listings/{listingId}/stops", options: { params: { path: { listingId: LISTING_ID } } } },
    ]);
  });

  it("stopApi_fourCommands_postPathsAndBodies: pause, resume, urgent unpublish and reinstate each send POST on their schema path once, with exactly the body given (the data version, and the group and the note as typed)", async () => {
    const paused = changed("PAUSED", 8);
    const pause = recording(paused);
    const pauseBody = { dataVersion: 7, reasonGroup: "OWNER_DEFERRAL", note: "  Chủ nhà hẹn tuần sau.\r\n" } as const;
    expect(await pauseListing(LISTING_ID, pauseBody, { callApi: pause.callApi as never })).toBe(paused);
    expect(pause.callApi).toHaveBeenCalledTimes(1);
    expect(pause.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/pause",
        options: { params: { path: { listingId: LISTING_ID } }, body: { dataVersion: 7, reasonGroup: "OWNER_DEFERRAL", note: "  Chủ nhà hẹn tuần sau.\r\n" } },
      },
    ]);

    const resumed = changed("PUBLISHED", 9, 2);
    const resume = recording(resumed);
    expect(await resumeListing(LISTING_ID, 8, { callApi: resume.callApi as never })).toBe(resumed);
    expect(resume.callApi).toHaveBeenCalledTimes(1);
    expect(resume.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/resumption",
        options: { params: { path: { listingId: LISTING_ID } }, body: { dataVersion: 8 } },
      },
    ]);

    const takenDown = changed("URGENTLY_UNPUBLISHED", 10);
    const takedown = recording(takenDown);
    const takedownBody = { dataVersion: 9, reasonGroup: "SUSPECTED_FRAUD", note: "Ảnh lấy từ tin khác." } as const;
    expect(await takeDownListing(LISTING_ID, takedownBody, { callApi: takedown.callApi as never })).toBe(takenDown);
    expect(takedown.callApi).toHaveBeenCalledTimes(1);
    expect(takedown.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/takedown",
        options: { params: { path: { listingId: LISTING_ID } }, body: { dataVersion: 9, reasonGroup: "SUSPECTED_FRAUD", note: "Ảnh lấy từ tin khác." } },
      },
    ]);

    const reinstated = changed("PUBLISHED", 11);
    const reinstate = recording(reinstated);
    expect(await reinstateListing(LISTING_ID, { dataVersion: 10, note: "Đã kiểm tra." }, { callApi: reinstate.callApi as never })).toBe(reinstated);
    expect(reinstate.callApi).toHaveBeenCalledTimes(1);
    expect(reinstate.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/reinstatement",
        options: { params: { path: { listingId: LISTING_ID } }, body: { dataVersion: 10, note: "Đã kiểm tra." } },
      },
    ]);
  });

  it("stopApi_failure_passedThrough: a refusal with its entries and no answer come back as they are", async () => {
    const refusal: ApiResult<ListingStateChange> = {
      ok: false,
      kind: "http",
      status: 403,
      code: "REVIEWER_NOT_INDEPENDENT",
      fieldErrors: [{ field: "reasons.AUTHOR", message: "The caller may not decide this revision." }],
    };
    const reinstate = recording(refusal);
    expect(await reinstateListing(LISTING_ID, { dataVersion: 10, note: "x" }, { callApi: reinstate.callApi as never })).toBe(refusal);

    const network: ApiResult<ListingStops> = { ok: false, kind: "network" };
    const read = recording(network);
    expect(await getListingStops(LISTING_ID, { callApi: read.callApi as never })).toBe(network);
  });
});
