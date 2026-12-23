import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingHistory } from "../types";

import { getListingHistory } from "./history-api";

/** A fake `callApi` that runs the request against a client recording each call, and answers `answer` as it is. */
function recording<T>(answer: ApiResult<T>) {
  const calls: { method: string; path: string; options: unknown }[] = [];
  const record = (method: string) => (path: string, options: unknown) => {
    calls.push({ method, path, options });
    return Promise.resolve();
  };
  const client = { GET: record("GET") };
  const callApi = vi.fn(async (run: (c: never) => unknown) => {
    await run(client as never);
    return answer as never;
  });
  return { calls, callApi };
}

const LISTING_ID = "01JG000000000000000000000L";
const ROW_ID = "01JH000000000000000000000H";

describe("the listing history call (listing-publish E06-S16a, spec section 4.2, UT-6)", () => {
  it("historyApi_getListingHistory_pathAndCursor: one GET of the listing's history, with the cursor only when one is given", async () => {
    const answer: ApiResult<ListingHistory> = { ok: true, status: 200, replayed: false, data: { items: [], hasMore: false, nextCursor: null } };
    const first = recording(answer);

    expect(await getListingHistory(LISTING_ID, null, { callApi: first.callApi as never })).toBe(answer);
    expect(first.callApi).toHaveBeenCalledTimes(1);
    expect(first.calls).toStrictEqual([
      { method: "GET", path: "/api/v1/staff/listings/{listingId}/history", options: { params: { path: { listingId: LISTING_ID } } } },
    ]);

    const next = recording(answer);

    expect(await getListingHistory(LISTING_ID, ROW_ID, { callApi: next.callApi as never })).toBe(answer);
    expect(next.calls).toStrictEqual([
      {
        method: "GET",
        path: "/api/v1/staff/listings/{listingId}/history",
        options: { params: { path: { listingId: LISTING_ID }, query: { cursor: ROW_ID } } },
      },
    ]);
  });
});
