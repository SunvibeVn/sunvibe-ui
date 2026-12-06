import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingArchive, ListingStateChange } from "../types";

import { archiveListing, getListingArchive } from "./archive-api";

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

const ARCHIVE: ApiResult<ListingArchive> = {
  ok: true,
  status: 200,
  replayed: false,
  data: {
    archived: true,
    reasonGroup: "OTHER",
    note: "Nhập hai lần.",
    archivedAt: "2026-11-30T03:12:00Z",
    bySystem: false,
    stateBefore: "URGENTLY_UNPUBLISHED",
    viewerMayArchive: false,
  },
};

const ARCHIVED: ApiResult<ListingStateChange> = {
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, state: "ARCHIVED", dataVersion: 8, wentLiveRevisionNo: null },
};

describe("archive calls (listing-publish E06-S9, spec sections 4.1, 4.2 and 6, SU-3)", () => {
  it("archiveApi_read_getOnItsPathOnce: the archive read sends GET on its schema path once with the listing id and no body, and answers as it came", async () => {
    const read = recording(ARCHIVE);
    expect(await getListingArchive(LISTING_ID, { callApi: read.callApi as never })).toBe(ARCHIVE);
    expect(read.callApi).toHaveBeenCalledTimes(1);
    expect(read.calls).toStrictEqual([
      { method: "GET", path: "/api/v1/staff/listings/{listingId}/archive", options: { params: { path: { listingId: LISTING_ID } } } },
    ]);
  });

  it("archiveApi_command_postPathAndBody: the archive sends POST on the same path once, with exactly the body given (the data version, the group and the note or null)", async () => {
    const archive = recording(ARCHIVED);
    expect(await archiveListing(LISTING_ID, { dataVersion: 7, reasonGroup: "OTHER", note: "  Nhập hai lần.\r\n" }, { callApi: archive.callApi as never })).toBe(
      ARCHIVED,
    );
    expect(archive.callApi).toHaveBeenCalledTimes(1);
    expect(archive.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/archive",
        options: { params: { path: { listingId: LISTING_ID } }, body: { dataVersion: 7, reasonGroup: "OTHER", note: "  Nhập hai lần.\r\n" } },
      },
    ]);

    const withoutNote = recording(ARCHIVED);
    await archiveListing(LISTING_ID, { dataVersion: 7, reasonGroup: "UNIT_LET", note: null }, { callApi: withoutNote.callApi as never });
    expect(withoutNote.calls).toStrictEqual([
      {
        method: "POST",
        path: "/api/v1/staff/listings/{listingId}/archive",
        options: { params: { path: { listingId: LISTING_ID } }, body: { dataVersion: 7, reasonGroup: "UNIT_LET", note: null } },
      },
    ]);
  });

  it("archiveApi_failure_passedThrough: a refusal with its entries and no answer come back as they are", async () => {
    const refusal: ApiResult<ListingStateChange> = {
      ok: false,
      kind: "http",
      status: 409,
      code: "LISTING_ARCHIVED",
      fieldErrors: [],
    };
    const archive = recording(refusal);
    expect(await archiveListing(LISTING_ID, { dataVersion: 7, reasonGroup: "OTHER", note: null }, { callApi: archive.callApi as never })).toBe(refusal);

    const network: ApiResult<ListingArchive> = { ok: false, kind: "network" };
    const read = recording(network);
    expect(await getListingArchive(LISTING_ID, { callApi: read.callApi as never })).toBe(network);
  });
});
