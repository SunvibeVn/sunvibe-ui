import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_LISTING } from "../lib/public-listing.test-support";

import { readPublicListing } from "./public-listing-api";

// The server-side anonymous read of one listing (listing-detail E07-S1 spec E07S1-D10, U-6). createPublicClient calls
// globalThis.fetch when it runs (src/lib/api/public-client.ts:134), so the stub of fetch is the API.
const CODE = "TD-2222-2222";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function answer(respond: (request: Request) => Promise<Response> | Response) {
  const requests: Request[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      requests.push(request);
      return respond(request);
    }),
  );
  return requests;
}

describe("readPublicListing", () => {
  beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "http://api.test:9000");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("publicListingApi_ok_found", async () => {
    const requests = answer(() => json(200, PUBLIC_LISTING));

    await expect(readPublicListing(CODE)).resolves.toEqual({ kind: "found", listing: PUBLIC_LISTING });

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("GET");
    expect(requests[0].url).toBe("http://api.test:9000/api/v1/public/listings/TD-2222-2222");
    expect(requests[0].credentials).toBe("omit");
    expect(requests[0].headers.get("Authorization")).toBeNull();
    expect(requests[0].headers.get("Cookie")).toBeNull();
  });

  it("publicListingApi_notFoundBody_notFound", async () => {
    answer(() => json(404, { code: "NOT_FOUND", message: "x", errors: [] }));

    await expect(readPublicListing(CODE)).resolves.toEqual({ kind: "not-found" });
  });

  it("publicListingApi_otherFailures_throwFixedError", async () => {
    const failures: Array<[string, (request: Request) => Promise<Response> | Response]> = [
      ["404 with no body", () => new Response(null, { status: 404 })],
      ["404 with another code", () => json(404, { code: "OTHER" })],
      ["429", () => json(429, { code: "RATE_LIMITED", message: "slow down", errors: [] })],
      ["500", () => json(500, { code: "INTERNAL_ERROR", message: "server text", errors: [] })],
      ["503", () => new Response("unavailable", { status: 503 })],
      ["fetch rejecting", () => Promise.reject(new TypeError("connection refused"))],
      ["200 with another code", () => json(200, { ...PUBLIC_LISTING, code: "TD-3333-3333" })],
      ["200 with malformed urlWords", () => json(200, { ...PUBLIC_LISTING, urlWords: "Can-Ho" })],
      ["200 without urlWords", () => json(200, { ...PUBLIC_LISTING, urlWords: undefined })],
    ];
    for (const [name, respond] of failures) {
      answer(respond);
      const error = await readPublicListing(CODE).then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(error, name).toBeInstanceOf(Error);
      expect((error as Error).message, name).toBe("listing read failed");
    }
  });

  it("publicListingApi_slowAnswer_throwsAfterTenSeconds", async () => {
    vi.useFakeTimers();
    answer(
      (request) =>
        new Promise<Response>((_, reject) => {
          request.signal.addEventListener("abort", () => reject(request.signal.reason));
        }),
    );

    let settled = false;
    const outcome = readPublicListing(CODE).then(
      () => {
        settled = true;
        return null;
      },
      (thrown: unknown) => {
        settled = true;
        return thrown;
      },
    );

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;
    expect(settled).toBe(true);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("listing read failed");
  });

  // listing-detail E07-S4 (E07S4-D13, ADR-012 decision 4): the stored read draws on the key's own budget and names no
  // visitor, because a "use cache" lookup cannot read the request. The value is plainly fake.
  it("publicListingApi_key_keyHeaderNeverTheVisitor", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", "test-key-0000000000000000000000000000");
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
    const requests = answer(() => json(200, PUBLIC_LISTING));

    await expect(readPublicListing(CODE)).resolves.toEqual({ kind: "found", listing: PUBLIC_LISTING });

    expect(requests).toHaveLength(1);
    expect(requests[0].headers.get("X-Sunvibe-Service-Key")).toBe("test-key-0000000000000000000000000000");
    expect(requests[0].headers.has("X-Sunvibe-Visitor-Ip")).toBe(false);
    expect(requests[0].headers.has("X-Forwarded-For")).toBe(false);
    expect(requests[0].url).toBe("http://api.test:9000/api/v1/public/listings/TD-2222-2222");
    expect(requests[0].credentials).toBe("omit");
  });

  it("publicListingApi_noKey_noKeyHeader", async () => {
    for (const key of [undefined, ""]) {
      vi.stubEnv("LISTING_READ_SERVICE_KEY", key);
      vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
      const requests = answer(() => json(200, PUBLIC_LISTING));

      await readPublicListing(CODE);

      expect(requests).toHaveLength(1);
      expect(requests[0].headers.has("X-Sunvibe-Service-Key"), String(key)).toBe(false);
      expect(requests[0].headers.has("X-Sunvibe-Visitor-Ip"), String(key)).toBe(false);
    }
  });

  // SV-352 item 1: a 3xx is a failed read, so the key never reaches the address it names.
  it("publicListingApi_redirect_failedNotFollowed", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", "test-key-0000000000000000000000000000");
    const requests = answer(
      () => new Response(null, { status: 307, headers: { Location: "http://other.test/api/v1/public/listings/TD-2222-2222" } }),
    );

    await expect(readPublicListing(CODE)).rejects.toThrow(/^listing read failed$/);

    expect(requests).toHaveLength(1);
    expect(requests[0].redirect).toBe("manual");
  });

  it("publicListingApi_baseUrl_readAtCallTime", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_BASE_URL", "");
    const requests = answer(() => json(200, PUBLIC_LISTING));
    vi.resetModules();

    // Loading the module reads no base URL, so a production build without API_BASE_URL still builds (E07S1-P7).
    const loaded = await import("./public-listing-api");

    await expect(loaded.readPublicListing(CODE)).rejects.toThrow("Missing environment variable: API_BASE_URL");
    expect(requests).toHaveLength(0);
  });
});
