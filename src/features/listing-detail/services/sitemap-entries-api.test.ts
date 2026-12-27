import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readSitemapEntries, SITEMAP_PAGE_TIMEOUT_MS } from "./sitemap-entries-api";

// One page of the sitemap feed, read by the web server (listing-detail E07-S4 spec 4.1, E07S4-D12, D13). As in
// public-listing-api.test.ts, the stub of fetch is the API. The key below is plainly fake.
const KEY = "test-key-0000000000000000000000000000";
const FEED = "http://api.test:9000/api/v1/public/listings/sitemap-entries";

const ENTRY = {
  code: "TD-7K3M-Q9TX",
  urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau",
  lastChangedAt: "2026-12-25T07:15:00.123456Z",
  provinceCode: "48",
  wardCode: "20242",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const feedPage = (entries: unknown[], nextAfter: unknown = null) => json(200, { entries, nextAfter });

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

/** The error of a read that must fail, or null when it did not. */
const failureOf = (read: Promise<unknown>): Promise<unknown> =>
  read.then(
    () => null,
    (thrown: unknown) => thrown,
  );

async function expectFixedError(respond: (request: Request) => Promise<Response> | Response, name: string, after: string | null = null) {
  answer(respond);
  const error = await failureOf(readSitemapEntries(after, SITEMAP_PAGE_TIMEOUT_MS));
  expect(error, name).toBeInstanceOf(Error);
  expect((error as Error).message, name).toBe("sitemap read failed");
}

describe("readSitemapEntries", () => {
  beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "http://api.test:9000");
    vi.stubEnv("LISTING_READ_SERVICE_KEY", KEY);
    vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", "x-real-ip");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sitemapEntriesApi_firstPage_pathKeyNoCookieManualRedirect", async () => {
    const requests = answer(() => feedPage([ENTRY]));

    // Of an entry only what the sitemap uses is kept.
    await expect(readSitemapEntries(null, SITEMAP_PAGE_TIMEOUT_MS)).resolves.toEqual({
      kind: "page",
      entries: [{ code: ENTRY.code, urlWords: ENTRY.urlWords, lastChangedAt: ENTRY.lastChangedAt }],
      nextAfterOrNull: null,
    });

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe("GET");
    expect(request.url).toBe(FEED);
    expect(request.headers.get("X-Sunvibe-Service-Key")).toBe(KEY);
    expect(request.headers.has("X-Sunvibe-Visitor-Ip")).toBe(false);
    expect(request.headers.has("X-Forwarded-For")).toBe(false);
    expect(request.headers.get("Authorization")).toBeNull();
    expect(request.headers.get("Cookie")).toBeNull();
    expect(request.credentials).toBe("omit");
    expect(request.redirect).toBe("manual");
  });

  it("sitemapEntriesApi_after_sentAsGiven", async () => {
    const requests = answer(() => feedPage([ENTRY], ENTRY.code));

    await expect(readSitemapEntries("TD-2222-2222", SITEMAP_PAGE_TIMEOUT_MS)).resolves.toMatchObject({
      kind: "page",
      nextAfterOrNull: "TD-7K3M-Q9TX",
    });

    expect(requests.map((request) => request.url)).toEqual([`${FEED}?after=TD-2222-2222`]);
  });

  it("sitemapEntriesApi_emptyList_isAPage", async () => {
    answer(() => feedPage([]));

    await expect(readSitemapEntries(null, SITEMAP_PAGE_TIMEOUT_MS)).resolves.toEqual({
      kind: "page",
      entries: [],
      nextAfterOrNull: null,
    });
  });

  it("sitemapEntriesApi_notFound_kindNotFound", async () => {
    answer(() => json(404, { code: "NOT_FOUND", message: "x", errors: [] }));

    await expect(readSitemapEntries(null, SITEMAP_PAGE_TIMEOUT_MS)).resolves.toEqual({ kind: "not-found" });
  });

  it("sitemapEntriesApi_otherFailures_throwFixedError", async () => {
    const failures: Array<[string, () => Promise<Response> | Response]> = [
      ["404 with another code", () => json(404, { code: "OTHER" })],
      ["404 with no body", () => new Response(null, { status: 404 })],
      ["400", () => json(400, { code: "VALIDATION_FAILED", message: "after", errors: [] })],
      ["429", () => json(429, { code: "RATE_LIMITED", message: "slow down", errors: [] })],
      ["500", () => json(500, { code: "INTERNAL_ERROR", message: "server text", errors: [] })],
      ["a dropped connection", () => Promise.reject(new TypeError("connection refused"))],
      ["200 with no JSON", () => new Response("<html></html>", { status: 200 })],
      ["200 with no body", () => new Response(null, { status: 200 })],
      ["200 with null", () => json(200, null)],
      ["200 without entries", () => json(200, { nextAfter: null })],
      ["200 without nextAfter", () => json(200, { entries: [] })],
    ];
    for (const [name, respond] of failures) await expectFixedError(respond, name);
  });

  it("sitemapEntriesApi_slowAnswer_throwsAtTheGivenLimit", async () => {
    expect(SITEMAP_PAGE_TIMEOUT_MS).toBe(10_000);
    vi.useFakeTimers();
    answer(
      (request) =>
        new Promise<Response>((_, reject) => {
          request.signal.addEventListener("abort", () => reject(request.signal.reason));
        }),
    );

    for (const limit of [SITEMAP_PAGE_TIMEOUT_MS, 1_500]) {
      let settled = false;
      const outcome = failureOf(readSitemapEntries(null, limit)).finally(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(limit - 1);
      expect(settled, String(limit)).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(((await outcome) as Error).message, String(limit)).toBe("sitemap read failed");
    }
  });

  it("sitemapEntriesApi_redirect_failedNotFollowed", async () => {
    const requests = answer(() => new Response(null, { status: 307, headers: { Location: "http://other.test/feed" } }));

    await expect(readSitemapEntries(null, SITEMAP_PAGE_TIMEOUT_MS)).rejects.toThrow(/^sitemap read failed$/);

    expect(requests).toHaveLength(1);
    expect(requests[0].redirect).toBe("manual");
  });

  it("sitemapEntriesApi_unusableEntry_throwsFixedError", async () => {
    const unusable: Array<[string, unknown]> = [
      ["no object", "TD-7K3M-Q9TX"],
      ["null", null],
      ["a lower-case code", { ...ENTRY, code: "td-7k3m-q9tx" }],
      ["a letter outside the alphabet", { ...ENTRY, code: "TD-7K3M-Q9TO" }],
      ["no code", { ...ENTRY, code: undefined }],
      ["words in upper case", { ...ENTRY, urlWords: "Can-Ho" }],
      ["words with a slash", { ...ENTRY, urlWords: "can/ho" }],
      ["words that end with a dash", { ...ENTRY, urlWords: "can-ho-" }],
      ["no words", { ...ENTRY, urlWords: null }],
      ["no time", { ...ENTRY, lastChangedAt: null }],
      ["a date alone", { ...ENTRY, lastChangedAt: "2026-12-25" }],
      ["a time without a zone", { ...ENTRY, lastChangedAt: "2026-12-25T07:15:00" }],
      ["another zone than UTC", { ...ENTRY, lastChangedAt: "2026-12-25T14:15:00+07:00" }],
      ["a month that is none", { ...ENTRY, lastChangedAt: "2026-13-25T07:15:00Z" }],
      ["a day that is none", { ...ENTRY, lastChangedAt: "2026-02-30T07:15:00Z" }],
      ["markup after the time", { ...ENTRY, lastChangedAt: "2026-12-25T07:15:00Z</lastmod>" }],
    ];
    // Beside a good entry: one unusable entry fails the page, so the sitemap is never a shorter list.
    for (const [name, entry] of unusable) await expectFixedError(() => feedPage([ENTRY, entry]), name);
  });

  it("sitemapEntriesApi_emptyWords_kept", async () => {
    answer(() => feedPage([{ ...ENTRY, urlWords: "", lastChangedAt: "2026-12-25T07:15:00Z", provinceCode: null, wardCode: null }]));

    await expect(readSitemapEntries(null, SITEMAP_PAGE_TIMEOUT_MS)).resolves.toEqual({
      kind: "page",
      entries: [{ code: ENTRY.code, urlWords: "", lastChangedAt: "2026-12-25T07:15:00Z" }],
      nextAfterOrNull: null,
    });
  });

  it("sitemapEntriesApi_cursorNotForward_throwsFixedError", async () => {
    const cursors: Array<[string, unknown]> = [
      ["equal to after", "TD-5555-5555"],
      ["before after", "TD-4444-4444"],
      ["no code", "next"],
      ["a lower-case code", "td-7k3m-q9tx"],
      ["an empty text", ""],
      ["a number", 250],
    ];
    for (const [name, cursor] of cursors) {
      await expectFixedError(() => feedPage([ENTRY], cursor), name, "TD-5555-5555");
    }

    // On the first page every code is forward.
    answer(() => feedPage([ENTRY], "TD-2222-2222"));
    await expect(readSitemapEntries(null, SITEMAP_PAGE_TIMEOUT_MS)).resolves.toMatchObject({ nextAfterOrNull: "TD-2222-2222" });
  });
});
