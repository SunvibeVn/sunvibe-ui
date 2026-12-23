import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readProvinceWards, readProvinces } from "./place-catalog-api";

// The catalog reads of the search page and the home form, made on the web server (listing-search E07-S8 spec 3.3,
// 4.2; E07S8-D3, D19, P8): anonymous, without the key or the visitor IP, redirects refused, 10 seconds, never throwing,
// and every answer they cannot use read as one failure. createPublicClient calls globalThis.fetch when it runs.
const KEY = "test-key-0000000000000000000000000000";

const PROVINCES = [{ code: "48", name: "Đà Nẵng" }];
const WARDS = [
  { code: "20194", name: "Hải Châu", type: "WARD" },
  { code: "20333", name: "Hòa Vang", type: "COMMUNE" },
  { code: "20400", name: "Hoàng Sa", type: "SPECIAL_ZONE" },
];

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

describe("place-catalog-api", () => {
  beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "http://api.test:9000");
    // A host that configures the key and the IP source: the catalog reads still send neither.
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("readProvinces_request_noKeyNoIpNoCredentialsManualRedirect", async () => {
    const requests = answer((request) =>
      request.url.endsWith("/provinces") ? json(200, PROVINCES) : json(200, WARDS),
    );

    await expect(readProvinces()).resolves.toEqual({ kind: "ok", items: PROVINCES });
    await expect(readProvinceWards("48")).resolves.toEqual({ kind: "ok", items: WARDS });

    expect(requests.map((request) => request.url)).toEqual([
      "http://api.test:9000/api/v1/public/provinces",
      "http://api.test:9000/api/v1/public/provinces/48/wards",
    ]);
    for (const request of requests) {
      expect(request.method).toBe("GET");
      expect(request.credentials).toBe("omit");
      expect(request.redirect).toBe("manual");
      expect(request.headers.get("X-Sunvibe-Service-Key")).toBeNull();
      expect(request.headers.get("X-Sunvibe-Visitor-Ip")).toBeNull();
      expect(request.headers.get("Authorization")).toBeNull();
      expect(request.headers.get("Cookie")).toBeNull();
      expect([...request.headers.values()].join(" ")).not.toContain(KEY);
    }

    // A province without a ward answers an empty list: a usable answer.
    answer(() => json(200, []));
    await expect(readProvinceWards("01")).resolves.toEqual({ kind: "ok", items: [] });
  });

  it("readCatalog_unusableOrFailedOrRedirect_failedNeverThrows", async () => {
    const consoleCalls = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    const failures: Array<[string, () => Promise<Response> | Response]> = [
      ["404", () => json(404, { code: "NOT_FOUND", message: "x", errors: [] })],
      ["429", () => json(429, { code: "RATE_LIMITED", message: "x", errors: [] })],
      ["500", () => json(500, { code: "INTERNAL_ERROR", message: "x", errors: [] })],
      ["307", () => new Response(null, { status: 307, headers: { Location: "http://elsewhere.test/" } })],
      ["not JSON", () => new Response("<html>", { status: 200, headers: { "Content-Type": "application/json" } })],
      ["no array", () => json(200, { items: PROVINCES })],
      ["no body", () => json(200, null)],
      ["fetch rejecting", () => Promise.reject(new TypeError("connection refused"))],
    ];
    for (const [name, respond] of failures) {
      const requests = answer(respond);

      await expect(readProvinces(), name).resolves.toEqual({ kind: "failed" });
      await expect(readProvinceWards("48"), name).resolves.toEqual({ kind: "failed" });
      expect(requests, name).toHaveLength(2);
    }

    const unusableProvinces: Array<[string, unknown]> = [
      ["a code with a sign", [{ code: "4-8", name: "Đà Nẵng" }]],
      ["a blank name", [{ code: "48", name: "  " }]],
      ["no name", [{ code: "48" }]],
      ["a number code", [{ code: 48, name: "Đà Nẵng" }]],
      ["a null entry", [null]],
    ];
    for (const [name, body] of unusableProvinces) {
      answer(() => json(200, body));
      await expect(readProvinces(), name).resolves.toEqual({ kind: "failed" });
    }

    // A production server without API_BASE_URL: one failure, no request, no throw.
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_BASE_URL", "");
    vi.resetModules();
    const loaded = await import("./place-catalog-api");
    const requests = answer(() => json(200, PROVINCES));
    await expect(loaded.readProvinces()).resolves.toEqual({ kind: "failed" });
    await expect(loaded.readProvinceWards("48")).resolves.toEqual({ kind: "failed" });
    expect(requests).toHaveLength(0);

    for (const spy of consoleCalls) expect(spy).not.toHaveBeenCalled();
  });

  it("readProvinceWards_unknownWardType_failed", async () => {
    const unusable: Array<[string, unknown]> = [
      ["an unknown kind", [WARDS[0], { code: "20195", name: "Thanh Khê", type: "DISTRICT" }]],
      ["no kind", [{ code: "20195", name: "Thanh Khê" }]],
      ["a lower-case kind", [{ code: "20195", name: "Thanh Khê", type: "ward" }]],
      ["a code of eleven characters", [{ code: "20195678901", name: "Thanh Khê", type: "WARD" }]],
      ["an empty name", [{ code: "20195", name: "", type: "WARD" }]],
    ];
    for (const [name, body] of unusable) {
      answer(() => json(200, body));

      await expect(readProvinceWards("48"), name).resolves.toEqual({ kind: "failed" });
    }
  });

  it("readCatalog_slowAnswer_failedAtTenSeconds", async () => {
    vi.useFakeTimers();
    answer(
      (request) =>
        new Promise<Response>((_, reject) => {
          request.signal.addEventListener("abort", () => reject(request.signal.reason));
        }),
    );

    let settled = false;
    const outcome = readProvinces().then((result) => {
      settled = true;
      return result;
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toEqual({ kind: "failed" });
    expect(settled).toBe(true);
  });
});
