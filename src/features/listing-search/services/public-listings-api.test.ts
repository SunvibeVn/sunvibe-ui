import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_LISTING_CARD, cards, listOf } from "../lib/public-listing-card.test-support";

import { readPublicListingSearch } from "./public-listings-api";

// The list read on the web server (listing-search E07-S13 spec section 5, E07S13-D4, D15; AC-1, AC-6, AC-11):
// anonymous, with the host's key and the visitor's IP where configured, never throwing, and every answer it cannot use
// read as one failure. createPublicClient calls globalThis.fetch when it runs, so the stub of fetch is the API. The
// home page's former read of a page alone is asked as `readPublicListingSearch({ page })`, the one read of both pages
// (listing-search E07-S9 spec 6.1, U10).
const KEY = "test-key-0000000000000000000000000000";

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

/** The headers of the visitor's request to the web server: a cookie, a token and a forged X-Forwarded-For. */
const visitorRequest = (extra: Record<string, string> = {}) =>
  new Headers({
    cookie: "__Host-sv_signed_in=throwaway-generation",
    authorization: "Bearer test-token-0000",
    "x-forwarded-for": "203.0.113.99",
    ...extra,
  });

describe("readPublicListingSearch, a page alone", () => {
  beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "http://api.test:9000");
    vi.stubEnv("LISTING_READ_SERVICE_KEY", undefined);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("readPublicListings_request_pageHeadersNoCredentials", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
    const requests = answer(() => json(200, listOf(cards(3))));

    await readPublicListingSearch({ page: 3 }, visitorRequest({ "x-real-ip": "198.51.100.23" }));

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe("GET");
    expect(request.url).toBe("http://api.test:9000/api/v1/public/listings?page=3");
    expect(request.credentials).toBe("omit");
    expect(request.headers.get("Authorization")).toBeNull();
    expect(request.headers.get("Cookie")).toBeNull();
    expect(request.headers.get("X-Sunvibe-Service-Key")).toBe(KEY);
    expect(request.headers.get("X-Sunvibe-Visitor-Ip")).toBe("198.51.100.23");

    vi.stubEnv("LISTING_READ_SERVICE_KEY", undefined);
    await readPublicListingSearch({ page: 1 }, visitorRequest({ "x-real-ip": "198.51.100.23" }));

    expect(requests).toHaveLength(2);
    expect(requests[1].url).toBe("http://api.test:9000/api/v1/public/listings?page=1");
    expect(requests[1].headers.get("X-Sunvibe-Service-Key")).toBeNull();
    expect(requests[1].headers.get("X-Sunvibe-Visitor-Ip")).toBeNull();
  });

  it("readPublicListings_baseUrl_readAtCallTime", async () => {
    const requests = answer(() => json(200, listOf(cards(1))));

    await readPublicListingSearch({ page: 1 }, visitorRequest());
    vi.stubEnv("API_BASE_URL", "http://other.test:9100");
    await readPublicListingSearch({ page: 1 }, visitorRequest());

    expect(requests.map((request) => new URL(request.url).origin)).toEqual([
      "http://api.test:9000",
      "http://other.test:9100",
    ]);

    // A production server without API_BASE_URL: the read fails as one result, with no request and no throw.
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_BASE_URL", "");
    vi.resetModules();
    const loaded = await import("./public-listings-api");
    await expect(loaded.readPublicListingSearch({ page: 1 }, visitorRequest())).resolves.toEqual({ kind: "failed" });
    expect(requests).toHaveLength(2);
  });

  it("readPublicListings_forgedForwardedFor_notCarried", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    for (const source of [undefined, "x-real-ip"]) {
      vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", source);
      const requests = answer(() => json(200, listOf(cards(1))));

      await readPublicListingSearch({ page: 1 }, visitorRequest());

      const sent = [...requests[0].headers.entries()];
      expect(sent.filter(([name]) => name === "x-forwarded-for"), String(source)).toEqual([]);
      expect(sent.filter(([, value]) => value.includes("203.0.113.99")), String(source)).toEqual([]);
      expect(requests[0].headers.get("X-Sunvibe-Visitor-Ip"), String(source)).toBeNull();
    }
  });

  it("readPublicListings_usableAnswer_ok", async () => {
    const usable: Array<[string, number, ReturnType<typeof listOf>]> = [
      ["three cards", 1, listOf(cards(3))],
      ["twenty cards, more pages", 2, listOf(cards(20), { count: 57, hasNext: true })],
      ["page 50 of a capped count", 50, listOf(cards(20), { count: 1000, countCapped: true })],
      ["no listing at all", 1, listOf([])],
      ["no listing on a later page", 4, listOf([])],
      ["past the end", 3, listOf([], { count: 25 })],
      ["a card without URL words", 1, listOf([{ ...PUBLIC_LISTING_CARD, urlWords: "" }])],
    ];
    for (const [name, page, list] of usable) {
      answer(() => json(200, list));

      await expect(readPublicListingSearch({ page }, visitorRequest()), name).resolves.toEqual({ kind: "ok", list });
    }
  });

  it("readPublicListings_unusableAnswers_failed", async () => {
    const unusable: Array<[string, number, unknown]> = [
      ["21 cards", 1, listOf(cards(21))],
      ["count -1", 1, listOf(cards(1), { count: -1 })],
      ["count 1001", 1, listOf(cards(1), { count: 1001 })],
      ["count 2.5", 1, listOf(cards(1), { count: 2.5 })],
      ["a capped count of 999", 1, listOf(cards(20), { count: 999, countCapped: true })],
      ["count 0 with a card", 1, listOf(cards(1), { count: 0 })],
      ["count 0 with a next page", 2, listOf([], { count: 0, hasNext: true })],
      ["page 1 with a count and no card", 1, listOf([], { count: 3 })],
      ["a card code with I and O", 1, listOf([{ ...PUBLIC_LISTING_CARD, code: "TD-IOIO-2345" }])],
      ["a lower-case card code", 1, listOf([{ ...PUBLIC_LISTING_CARD, code: "td-2222-2222" }])],
      ["URL words not in the pattern", 1, listOf([{ ...PUBLIC_LISTING_CARD, urlWords: "Can-Ho" }])],
      ["no cards array", 1, { count: 0, countCapped: false, hasNext: false }],
      ["a count that is no number", 1, { ...listOf(cards(1)), count: "1" }],
      ["no body", 1, null],
    ];
    for (const [name, page, body] of unusable) {
      answer(() => json(200, body));

      await expect(readPublicListingSearch({ page }, visitorRequest()), name).resolves.toEqual({ kind: "failed" });
    }
  });

  it("readPublicListings_errorsAndNetwork_failedNeverThrows", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
    const consoleCalls = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    const failures: Array<[string, (request: Request) => Promise<Response> | Response]> = [
      [
        "400 VALIDATION_FAILED",
        () =>
          json(400, {
            code: "VALIDATION_FAILED",
            message: "Validation failed.",
            errors: [{ field: "page", message: "This value is not accepted." }],
          }),
      ],
      ["404 NOT_FOUND (the API switched off)", () => json(404, { code: "NOT_FOUND", message: "x", errors: [] })],
      ["429 RATE_LIMITED", () => json(429, { code: "RATE_LIMITED", message: "slow down", errors: [] })],
      ["500 INTERNAL_ERROR", () => json(500, { code: "INTERNAL_ERROR", message: "server text", errors: [] })],
      ["503 without JSON", () => new Response("unavailable", { status: 503 })],
      ["200 that is no JSON", () => new Response("<html>", { status: 200, headers: { "Content-Type": "application/json" } })],
      ["fetch rejecting", () => Promise.reject(new TypeError("connection refused"))],
    ];
    for (const [name, respond] of failures) {
      answer(respond);

      const result = await readPublicListingSearch({ page: 1 }, visitorRequest({ "x-real-ip": "198.51.100.23" }));

      expect(result, name).toEqual({ kind: "failed" });
      expect(JSON.stringify(result), name).not.toContain(KEY);
    }
    for (const spy of consoleCalls) expect(spy).not.toHaveBeenCalled();
  });

  it("readPublicListings_slowAnswer_failedAtTenSeconds", async () => {
    vi.useFakeTimers();
    answer(
      (request) =>
        new Promise<Response>((_, reject) => {
          request.signal.addEventListener("abort", () => reject(request.signal.reason));
        }),
    );

    let settled = false;
    const outcome = readPublicListingSearch({ page: 1 }, visitorRequest()).then((result) => {
      settled = true;
      return result;
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toEqual({ kind: "failed" });
    expect(settled).toBe(true);
  });

  // listing-search E07-S8 spec 3.3, S8-AC-22 (SV-352 item 1, E07S8-D17, P8): the keyed read refuses redirects, so the key
  // and the visitor IP never reach the address a 3xx names; the 3xx is a failed read, never followed.
  it("readPublicListings_redirect_failedNotFollowed", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    const requests = answer(
      () => new Response(null, { status: 307, headers: { Location: "http://elsewhere.test/api/v1/public/listings?page=2" } }),
    );

    await expect(readPublicListingSearch({ page: 1 }, visitorRequest())).resolves.toEqual({ kind: "failed" });

    expect(requests).toHaveLength(1);
    expect(requests[0].redirect).toBe("manual");
  });
});

// The search page's list read (listing-search E07-S8 spec 3.3, 4.1; S8-AC-21, S8-AC-22; E07S8-D17, P8): the applied
// values only, with the key and the visitor IP of the home read, the same checks of the answer, redirects refused.
describe("readPublicListingSearch", () => {
  beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "http://api.test:9000");
    vi.stubEnv("LISTING_READ_SERVICE_KEY", undefined);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("readPublicListingSearch_request_appliedQueryKeyAndIp", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
    const requests = answer(() => json(200, listOf(cards(3), { count: 23 })));

    await readPublicListingSearch(
      { page: 2, province: "48", ward: ["20194", "20242"], rentFrom: 5_000_000, rentTo: 8_000_000, sort: "RENT_ASC" },
      visitorRequest({ "x-real-ip": "198.51.100.23" }),
    );

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe("GET");
    // listing-search E07-S9 spec 4.1: the two rents as the list API names them.
    expect(request.url).toBe(
      "http://api.test:9000/api/v1/public/listings?page=2&province=48&ward=20194&ward=20242&rentFrom=5000000&rentTo=8000000&sort=RENT_ASC",
    );
    expect(request.credentials).toBe("omit");
    expect(request.redirect).toBe("manual");
    expect(request.headers.get("Authorization")).toBeNull();
    expect(request.headers.get("Cookie")).toBeNull();
    expect(request.headers.get("X-Forwarded-For")).toBeNull();
    expect(request.headers.get("X-Sunvibe-Service-Key")).toBe(KEY);
    expect(request.headers.get("X-Sunvibe-Visitor-Ip")).toBe("198.51.100.23");

    // Page 1 of no filter and the default order: `page` alone, as the home read sends it (S8-AC-39).
    await readPublicListingSearch({ page: 1 }, visitorRequest());
    expect(requests[1].url).toBe("http://api.test:9000/api/v1/public/listings?page=1");
    // A rent of 0 is sent as a value.
    await readPublicListingSearch({ page: 1, rentFrom: 0 }, visitorRequest());
    expect(requests[2].url).toBe("http://api.test:9000/api/v1/public/listings?page=1&rentFrom=0");
  });

  it("readPublicListingSearch_unusableAnswers_failed", async () => {
    const unusable: Array<[string, number, unknown]> = [
      ["21 cards", 1, listOf(cards(21))],
      ["count -1", 1, listOf(cards(1), { count: -1 })],
      ["count 1001", 1, listOf(cards(1), { count: 1001 })],
      ["a capped count of 999", 1, listOf(cards(20), { count: 999, countCapped: true })],
      ["count 0 with a card", 1, listOf(cards(1), { count: 0 })],
      ["count 0 with a next page", 2, listOf([], { count: 0, hasNext: true })],
      ["page 1 with a count and no card", 1, listOf([], { count: 3 })],
      ["a card code with I and O", 1, listOf([{ ...PUBLIC_LISTING_CARD, code: "TD-IOIO-2345" }])],
      ["URL words not in the pattern", 1, listOf([{ ...PUBLIC_LISTING_CARD, urlWords: "Can-Ho" }])],
      ["no cards array", 1, { count: 0, countCapped: false, hasNext: false }],
      ["no body", 1, null],
    ];
    for (const [name, page, body] of unusable) {
      answer(() => json(200, body));

      await expect(readPublicListingSearch({ page, province: "48" }, visitorRequest()), name).resolves.toEqual({
        kind: "failed",
      });
    }
    for (const [name, respond] of [
      ["400", () => json(400, { code: "VALIDATION_FAILED", message: "x", errors: [{ field: "ward", message: "x" }] })],
      ["429", () => json(429, { code: "RATE_LIMITED", message: "x", errors: [] })],
      ["fetch rejecting", () => Promise.reject(new TypeError("connection refused"))],
    ] as const) {
      answer(respond);

      await expect(readPublicListingSearch({ page: 1 }, visitorRequest()), name).resolves.toEqual({ kind: "failed" });
    }
    answer(() => json(200, listOf(cards(2), { count: 22, hasNext: true })));
    await expect(readPublicListingSearch({ page: 1, ward: ["20242"] }, visitorRequest())).resolves.toEqual({
      kind: "ok",
      list: listOf(cards(2), { count: 22, hasNext: true }),
    });
  });

  it("readPublicListingSearch_redirect_failedNotFollowed", async () => {
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    const requests = answer(
      () => new Response(null, { status: 307, headers: { Location: "http://elsewhere.test/api/v1/public/listings?page=2" } }),
    );

    await expect(readPublicListingSearch({ page: 1, province: "48" }, visitorRequest())).resolves.toEqual({
      kind: "failed",
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].redirect).toBe("manual");
  });
});
