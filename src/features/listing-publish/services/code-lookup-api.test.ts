import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingCodeLookup } from "../types";

import { getListingCodeLookup } from "./code-lookup-api";

/** A fake `callApi` that runs the request against a client recording each call, and answers `answer` as it is. */
function recording<T>(answer: ApiResult<T>) {
  const calls: { method: string; path: string; options: unknown }[] = [];
  const record = (method: string) => (path: string, options: unknown) => {
    calls.push({ method, path, options });
    return Promise.resolve();
  };
  const client = { GET: record("GET"), POST: record("POST") };
  const callApi = vi.fn(async (run: (c: never) => unknown) => {
    await run(client as never);
    return answer as never;
  });
  return { calls, callApi };
}

describe("the code lookup call (listing-detail E07-S15b, spec section 5, E07S15b-D2, UT-1)", () => {
  it("codeLookupApi_get_pathAndUnchangedText: one GET of the lookup whose query holds the text as typed, its answer returned as it is", async () => {
    const answer: ApiResult<ListingCodeLookup> = {
      ok: true,
      status: 200,
      replayed: false,
      data: { outcome: "NO_MATCH", listing: null },
    };
    const { calls, callApi } = recording(answer);

    const result = await getListingCodeLookup("  td 7k3m q9tx ", { callApi: callApi as never });

    expect(result).toBe(answer);
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      {
        method: "GET",
        path: "/api/v1/staff/listings/code-lookup",
        options: { params: { query: { code: "  td 7k3m q9tx " } } },
      },
    ]);
  });
});
