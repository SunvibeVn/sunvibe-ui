import createClient from "openapi-fetch";
import { describe, expect, it } from "vitest";

import type { paths } from "@/api/generated/schema";
import type { ApiCall, CallOptions } from "@/features/auth/client";
import { toPublicResult } from "@/lib/api";

import type { ListingDeps } from "./listing-api";
import { getListingPhotoImage, type PhotoVariant } from "./photo-image-transport";

// The Bearer, the 401 rule and the deadline itself are the session client's (api-client.test.ts); here: what an image
// read asks of it, and what it makes of the answer.

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

/** `callApi` over a client whose server gives `reply`, recording each request and its options. */
function setup(reply: () => Response) {
  const requests: Request[] = [];
  const options: (CallOptions | undefined)[] = [];
  const client = createClient<paths>({
    baseUrl: "http://api.test",
    fetch: async (request) => {
      requests.push(request);
      return reply();
    },
  });
  const deps: ListingDeps = {
    callApi: async <T>(run: ApiCall<T>, callOptions?: CallOptions) => {
      options.push(callOptions);
      return toPublicResult(run(client));
    },
  };
  const read = (variant: PhotoVariant, signal = new AbortController().signal) => getListingPhotoImage("L1", "P1", variant, { signal }, deps);
  return { requests, options, read };
}

const answered = (type: string | null) => () => new Response(JPEG, { status: 200, headers: type === null ? {} : { "Content-Type": type } });

const refused = (status: number, code: string, field: string | null, retryAfter: string | null) => () =>
  new Response(JSON.stringify({ code, message: "Fixed server message.", errors: field === null ? [] : [{ field, message: "x" }] }), {
    status,
    headers: { "Content-Type": "application/json", ...(retryAfter === null ? {} : { "Retry-After": retryAfter }) },
  });

describe("image reads of a listing photo (listing-publish E06-S13, spec section 6, S13-AC-7, AC-19)", () => {
  it("photoImage_jpeg_blobNoStore: one GET on the photo's content path, never from or into the HTTP cache, stopped by the caller's signal; the answer is an image/jpeg blob of the same bytes", async () => {
    const { requests, read } = setup(answered("image/jpeg"));
    const stop = new AbortController();
    const result = await read("thumbnail", stop.signal);
    expect(result.ok && result.data.type).toBe("image/jpeg");
    if (!result.ok) return;
    expect(new Uint8Array(await result.data.arrayBuffer())).toEqual(JPEG);
    expect(requests.map(({ method, url, cache }) => ({ method, url, cache }))).toEqual([
      { method: "GET", url: "http://api.test/api/v1/staff/listings/L1/photos/P1/content/thumbnail", cache: "no-store" },
    ]);
    expect(requests[0].signal.aborted).toBe(false);
    stop.abort();
    expect(requests[0].signal.aborted).toBe(true);
  });

  it("photoImage_otherType_notJpeg: a 200 of any other type, or of none, gives no blob; parameters after the type do not count", async () => {
    for (const type of ["text/html", "image/svg+xml", "image/png", "application/octet-stream", "image/jpeg2000", null]) {
      expect(await setup(answered(type)).read("preview")).toEqual({ ok: false, kind: "not-jpeg" });
    }
    const withParameters = await setup(answered("Image/JPEG; charset=binary")).read("preview");
    expect(withParameters.ok && withParameters.data.type).toBe("image/jpeg");
  });

  it("photoImage_errorAnswer_codeFieldsAndRetryAfter: a refusal keeps its status, code, fields and Retry-After, and a lost answer stays a network failure", async () => {
    expect(await setup(refused(429, "RATE_LIMITED", "concurrency", "2")).read("thumbnail")).toMatchObject({
      ok: false,
      kind: "http",
      status: 429,
      code: "RATE_LIMITED",
      fieldErrors: [{ field: "concurrency" }],
      retryAfterSeconds: 2,
    });
    expect(await setup(refused(409, "MEDIA_NOT_AVAILABLE", null, null)).read("preview")).toMatchObject({
      ok: false,
      kind: "http",
      status: 409,
      code: "MEDIA_NOT_AVAILABLE",
      fieldErrors: [],
      retryAfterSeconds: undefined,
    });
    const lost = setup(() => {
      throw new TypeError("Failed to fetch");
    });
    expect(await lost.read("preview")).toEqual({ ok: false, kind: "network" });
  });

  it("photoImage_full_longerLimit: 60 seconds for the thumbnail and the preview, 300 for the full image", async () => {
    const { options, read } = setup(answered("image/jpeg"));
    for (const variant of ["thumbnail", "preview", "full"] as const) await read(variant);
    expect(options).toEqual([{ timeoutMs: 60_000 }, { timeoutMs: 60_000 }, { timeoutMs: 300_000 }]);
  });

  it("photoImage_abortedBefore_nothingSent: a read stopped before it starts asks nothing, not even for a token", async () => {
    const { requests, options, read } = setup(answered("image/jpeg"));
    const stop = new AbortController();
    stop.abort();
    expect(await read("preview", stop.signal)).toEqual({ ok: false, kind: "network" });
    expect([options.length, requests.length]).toEqual([0, 0]);
  });
});
