import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { once } from "node:events";

import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

import { type ListAnswer, type PublicListingStub, startPublicListingStub, STUB_LISTING } from "./support/public-listing-stub";

// listing-detail E07-S4 (spec E07S4-D15, section 6.3; ADR-012 decision 7): the stored listing pages and the sitemap on a
// production build, and the signed call that drops them. Run with exactly:
//
//   E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 npm run e2e -- --grep @listing-build
//
// The run's own server (port 3000) has no public key and no service key, so this spec starts a second one of the same
// build, on port 3100, with a stub of the API of its own and its own environment: a key pair made here at run time and a
// made-up service key. Both servers write their stored pages into one build folder, so every test has listing codes no
// other test or spec uses. A failed test starts another worker, with a new second server that has nothing in memory: no
// test needs what an earlier one stored.
//
// Nobody signs in. No message of this spec holds the key pair or the service key.

const COMMAND =
  "E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 npm run e2e -- --grep @listing-build";

const STUB_PORT = 18082;
const SITE = "http://localhost:3100";
const START_TIMEOUT_MS = 60_000;

/** The build's own address, which the sitemap lists whatever port answers (src/config/site.ts). */
const WWW = "https://www.sunvibe.vn";
const LAST_CHANGED_AT = "2026-12-25T07:15:00Z";
const SIGNAL_KEY_ID = "e2e-key-0001";

const NOT_FOUND = {
  heading: "Không tìm thấy tin đăng",
  message: "Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên 43space.",
} as const;

const titleOf = (code: string) => `Căn hộ thử ${code}`;
const pathOf = (code: string) => `/properties/${STUB_LISTING.urlWords}-${code.toLowerCase()}`;

/** The API's answer for a shown listing. */
const shown = (code: string): ListAnswer => ({ status: 200, body: { ...STUB_LISTING, code, title: titleOf(code) } });

/** One page of the sitemap feed. */
const feedPage = (codes: string[], nextAfter: string | null = null): ListAnswer => ({
  status: 200,
  body: {
    entries: codes.map((code) => ({ code, urlWords: STUB_LISTING.urlWords, lastChangedAt: LAST_CHANGED_AT })),
    nextAfter,
  },
});

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Whether a server answers on the second port. */
async function siteAnswers(): Promise<boolean> {
  try {
    return (await fetch(`${SITE}/robots.txt`, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

test.use({ trace: "off" });

test.describe("stored listing pages and the sitemap on a production build (listing-detail E07S4-D15) @build-only @listing-build", () => {
  const pair = generateKeyPairSync("ed25519");
  let stub: PublicListingStub | undefined;
  let server: ChildProcess | undefined;

  const api = (): PublicListingStub => {
    if (!stub) throw new Error("the stub of the API is not running");
    return stub;
  };

  test.beforeAll(async () => {
    test.setTimeout(START_TIMEOUT_MS + 30_000);
    if (!process.env.API_BASE_URL) throw new Error(`API_BASE_URL is not set. Run these tests with: ${COMMAND}`);
    if (await siteAnswers()) throw new Error(`A server already answers at ${SITE}. Stop it and run again.`);
    stub = await startPublicListingStub(STUB_PORT);

    const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", new URL(SITE).port], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        API_BASE_URL: `http://127.0.0.1:${STUB_PORT}`,
        LISTING_READ_SERVICE_KEY: "e2e-stub-key",
        // The host names a source of the visitor's IP, so a stored read that named a visitor would show at the stub.
        LISTING_READ_VISITOR_IP_HEADER: "x-real-ip",
        LISTING_PAGE_SIGNAL_KEY_ID: SIGNAL_KEY_ID,
        LISTING_PAGE_SIGNAL_PUBLIC_KEY: pair.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    server = child;
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += String(chunk)));
    child.once("error", (error) => (output += error.message));
    // A worker that ends without its afterAll must not leave the port taken.
    process.once("exit", () => child.kill("SIGKILL"));

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (!(await siteAnswers())) {
      if (child.exitCode !== null || Date.now() > deadline) {
        throw new Error(`The second server did not start (exit code ${child.exitCode}): ${output.slice(-2_000)}`);
      }
      await pause(250);
    }
  });

  test.afterAll(async () => {
    try {
      if (server && server.exitCode === null && server.signalCode === null) {
        const ended = once(server, "exit");
        // Not SIGTERM: Next then waits for every open connection, and this server has nothing to save.
        server.kill("SIGKILL");
        await ended;
      }
    } finally {
      await stub?.close();
    }
  });

  /** The signed call of the API (spec 4.3), signed with this run's key unless another is given. */
  async function signal(tags: string[], key: KeyObject = pair.privateKey): Promise<{ status: number; body: string }> {
    const body = JSON.stringify({ tags });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await fetch(`${SITE}/listing-pages/revalidation`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sunvibe-Key-Id": SIGNAL_KEY_ID,
        "X-Sunvibe-Timestamp": timestamp,
        "X-Sunvibe-Signature": sign(null, Buffer.from(`v1:${timestamp}:${body}`), key).toString("base64"),
      },
      body,
    });
    return { status: response.status, body: await response.text() };
  }

  const ACCEPTED = { status: 204, body: "" };

  /** Opens the page of a shown listing twice, so that it is stored; returns how often its listing was read. */
  async function storePage(request: APIRequestContext, code: string): Promise<number> {
    api().setDetailAnswer(code, shown(code));
    await expectShown(request, code);
    const reads = api().calls(code);
    expect(reads, code).toBeGreaterThanOrEqual(1);
    await expectShown(request, code);
    expect(api().calls(code), `${code} is stored`).toBe(reads);
    return reads;
  }

  async function expectShown(request: APIRequestContext, code: string): Promise<void> {
    const response = await request.get(`${SITE}${pathOf(code)}`);
    expect(response.status(), code).toBe(200);
    expect(await response.text(), code).toContain(titleOf(code));
  }

  /** Opens a page that must be the listing not-found answer (BR-6); returns the text of its `main`. */
  async function expectNotFound(page: Page, path: string): Promise<string> {
    const response = await page.goto(`${SITE}${path}`);
    expect(response?.status(), path).toBe(404);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: NOT_FOUND.heading }), path).toBeVisible();
    await expect(main.getByText(NOT_FOUND.message, { exact: true }), path).toBeVisible();
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute("content", /noindex/);
    return (await main.innerText()).trim();
  }

  /** The addresses the sitemap lists now. */
  async function sitemapAddresses(request: APIRequestContext): Promise<string[]> {
    const response = await request.get(`${SITE}/sitemap.xml`);
    expect(response.status(), "status of /sitemap.xml").toBe(200);
    return [...(await response.text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);
  }

  test("revalidationBuild_removedListing_404AfterTheSignal (S4-AC-1, S4-AC-2, S4-AC-9)", async ({ page, request }) => {
    const code = "TD-FFFF-2222";
    const reads = await storePage(request, code);

    // Removed at the API: the stored page still answers, without a read.
    api().setDetailAnswer(code, null);
    await expectShown(request, code);
    expect(api().calls(code)).toBe(reads);

    expect(await signal([`listing-${code}`])).toEqual(ACCEPTED);

    // The very next request: not the stored page once more.
    const text = await expectNotFound(page, pathOf(code));
    expect(api().calls(code)).toBeGreaterThan(reads);
    // Nothing tells it from the page of a code that never existed.
    expect(text).toBe(await expectNotFound(page, pathOf("TD-FFFF-9999")));
  });

  test("revalidationBuild_removedListing_leavesTheSitemapOtherPageStored (S4-AC-10, S4-AC-12)", async ({ request }) => {
    const [removed, kept] = ["TD-GGGG-2222", "TD-GGGG-3333"];
    await storePage(request, removed);
    const keptReads = await storePage(request, kept);
    api().setSitemapAnswers([feedPage([removed, kept])]);

    const response = await request.get(`${SITE}/sitemap.xml`);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(`<lastmod>${LAST_CHANGED_AT}</lastmod>`);
    const all = [`${WWW}/`, `${WWW}/trust-policy`, `${WWW}${pathOf(removed)}`, `${WWW}${pathOf(kept)}`];
    const feedReads = api().sitemapRecords().length;
    expect(await sitemapAddresses(request)).toEqual(all);

    // Out of the feed: the stored list still answers, without a read.
    api().setDetailAnswer(removed, null);
    api().setSitemapAnswers([feedPage([kept])]);
    expect(await sitemapAddresses(request)).toEqual(all);
    expect(api().sitemapRecords()).toHaveLength(feedReads);

    expect(await signal([`listing-${removed}`, "listing-sitemap"])).toEqual(ACCEPTED);

    expect(await sitemapAddresses(request)).toEqual([`${WWW}/`, `${WWW}/trust-policy`, `${WWW}${pathOf(kept)}`]);
    await expectShown(request, kept);
    expect(api().calls(kept), "the other page is still the stored one").toBe(keptReads);
  });

  test("revalidationBuild_tagListings_everyPageBuiltAgain (S4-AC-19, S4-AC-20)", async ({ request }) => {
    const codes = ["TD-HHHH-2222", "TD-HHHH-3333"];
    const reads = new Map<string, number>();
    for (const code of codes) reads.set(code, await storePage(request, code));

    expect(await signal(["listings"])).toEqual(ACCEPTED);

    for (const code of codes) {
      await expectShown(request, code);
      expect(api().calls(code), code).toBeGreaterThan(reads.get(code) ?? 0);
    }
  });

  test("revalidationBuild_badSignature_401NothingDropped (S4-AC-8)", async ({ request }) => {
    const code = "TD-JJJJ-2222";
    const reads = await storePage(request, code);
    api().setDetailAnswer(code, null);

    const other = generateKeyPairSync("ed25519").privateKey;
    expect(await signal([`listing-${code}`, "listings"], other)).toEqual({ status: 401, body: '{"code":"UNAUTHORIZED"}' });

    await expectShown(request, code);
    expect(api().calls(code)).toBe(reads);
  });

  test("revalidationBuild_reads_carryTheKeyAndNoVisitor (S4-AC-13, S4-AC-17)", async ({ request }) => {
    const code = "TD-KKKK-2222";
    const headers = { "x-real-ip": "203.0.113.7", "x-forwarded-for": "203.0.113.8" };
    const asked = { keyPresent: true, visitorIpCame: false };

    api().setDetailAnswer(code, shown(code));
    expect((await request.get(`${SITE}${pathOf(code)}`, { headers })).status()).toBe(200);
    const details = api().detailRecords().filter((record) => record.code === code);
    expect(details.length).toBeGreaterThanOrEqual(1);
    for (const record of details) expect(record).toEqual({ code, ...asked });

    // No list is stored, whatever ran before.
    expect(await signal(["listing-sitemap"])).toEqual(ACCEPTED);
    const before = api().sitemapRecords().length;
    api().setSitemapAnswers([{ status: 500, body: { code: "INTERNAL_ERROR" } }]);
    expect((await request.get(`${SITE}/sitemap.xml`, { headers })).status()).toBe(500);
    const failed = api().sitemapRecords().length;
    expect(failed).toBeGreaterThan(before);

    // The failure was not stored: the next request reads the feed again, page by page.
    api().setSitemapAnswers([feedPage([code], code), feedPage([])]);
    expect(await sitemapAddresses(request)).toEqual([`${WWW}/`, `${WWW}/trust-policy`, `${WWW}${pathOf(code)}`]);
    const records = api().sitemapRecords();
    expect(records.slice(failed).map((record) => record.query)).toEqual(["", `after=${code}`]);
    for (const { query, ...caller } of records.slice(before)) expect(caller, query).toEqual(asked);
  });

  test("revalidationBuild_storedNotFound_shownAfterTheSignal (S4-AC-4)", async ({ page, request }) => {
    const code = "TD-LLLL-2222";
    await expectNotFound(page, pathOf(code));
    const reads = api().calls(code);
    expect(reads).toBeGreaterThanOrEqual(1);

    // Put live at the API: the address still gives the stored not-found answer, without a read.
    api().setDetailAnswer(code, shown(code));
    await expectNotFound(page, pathOf(code));
    expect(api().calls(code)).toBe(reads);

    expect(await signal([`listing-${code}`, "listing-sitemap"])).toEqual(ACCEPTED);

    await expectShown(request, code);
    expect(api().calls(code)).toBeGreaterThan(reads);
  });
});
