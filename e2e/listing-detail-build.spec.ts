import { type APIResponse, expect, test, type Page } from "@playwright/test";

import { type PublicListingStub, startPublicListingStub, STUB_CODES, STUB_LISTING } from "./support/public-listing-stub";

// listing-detail E07-S1 (spec E07S1-D17, ADR-012 decision 5): the public listing page on a production build, reading a
// stub of the API (e2e/support/public-listing-stub.ts) on the port of API_BASE_URL. Run with exactly:
//
//   E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 npm run e2e -- --grep @listing-build
//
// Tagged @build-only @listing-build, never @production: the CI job that runs --grep @production builds without the
// switch and must not select it. Without API_BASE_URL it fails in beforeAll, naming that command (no skip). The main
// suite runs one worker in file order (playwright.config.ts), so the tests below run in order against one stub, and each
// status case is the first request of its code or segment after the server started: only `placeholder` is prerendered.
// It signs nobody in; the only cookie is the throwaway sign-in hint of B-7.

const COMMAND =
  "E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 npm run e2e -- --grep @listing-build";

const CANONICAL = `/properties/${STUB_LISTING.urlWords}-${STUB_LISTING.code.toLowerCase()}`;
const DESCRIPTION =
  "Căn hộ chung cư, 2 phòng ngủ, 65 m², cho thuê dài hạn tại Phường Hải Châu, Đà Nẵng. Giá 8.000.000 ₫/tháng, có phí bắt buộc khác.";
const NOT_FOUND = {
  heading: "Không tìm thấy tin đăng",
  message: "Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên 43space.",
  tabTitle: "Không tìm thấy tin đăng | 43space",
} as const;
const FAILURE_MESSAGE = "Trang tạm thời chưa tải được. Vui lòng thử lại sau ít phút.";

/** What 43Space checked, as the page shows it for the stub listing (listing-detail E07-S3 spec 6.3, E07S3-D13, D21). */
const CHECKS = {
  title: "43space đã kiểm tra",
  agreement:
    "Người cho thuê đã ký thỏa thuận cho 43space quảng cáo căn này và đã xác nhận giá thuê, tiền cọc và đủ các khoản phí bắt buộc ghi trên trang; một quản lý của 43space đã đối chiếu với văn bản đã ký.",
  confirmed: "Người cho thuê xác nhận với nhân viên 43space là căn còn trống, ngày 03/12/2026.",
  warning:
    "43space không thu phí môi giới của người thuê và không giữ tiền cọc hay tiền thuê. Không ai được nhân danh 43space đòi bạn chuyển tiền. Chỉ đặt cọc sau khi đã xem căn tận nơi và ký hợp đồng thuê bằng văn bản với người cho thuê. Nếu có người đòi bạn chuyển tiền trước, hãy báo ngay cho 43space.",
} as const;
const TRUST_LINK = "43space kiểm tra những gì?";

/**
 * The trust policy page of a build with no company channel (E07S3-D15, spec 6.4): BR-13's parts as the unset state
 * shows them, part 5 in its unset form and no part 7.
 */
const TRUST_POLICY = {
  path: "/trust-policy",
  title: "Chính sách niềm tin",
  parts: [
    "43space là bên môi giới",
    "43space đã kiểm tra những gì",
    "43space chưa kiểm tra",
    "Cảnh báo",
    "Cách báo 43space một vấn đề của tin",
    "43space làm gì khi được báo",
  ],
  reportUnset:
    "Nếu thấy một tin có điều đáng ngờ, nhất là khi có người đòi bạn chuyển tiền trước, hãy làm theo lời cảnh báo ở trên.",
  version: "Chính sách niềm tin, phiên bản 14/11/2026",
} as const;

/** The sign-in hint cookie of a production build (browser-cookies.ts), as e2e/home-prerender.spec.ts builds it. */
const HINT_COOKIE = "__Host-sv_signed_in=throwaway-generation";
const LOG_IN = 'aria-label="Log in"';
const ACCOUNT = '<span class="sr-only">Account</span>';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

/** The `content` of the first `<meta>` whose attribute `key` is `value` in an HTML text, or null. */
function metaContent(html: string, key: "name" | "property", value: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/g) ?? []) {
    if (tag.includes(`${key}="${value}"`)) return /\bcontent="([^"]*)"/.exec(tag)?.[1] ?? "";
  }
  return null;
}

/** Undoes the HTML escaping React applies to text and attribute values. */
const unescapeHtml = (text: string): string =>
  text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

const noindex = (html: string): boolean => /noindex/.test(metaContent(html, "name", "robots") ?? "");

/**
 * Each `Location` header of an answer, read one by one. On the first request of a segment Next 16.4.6 sends the
 * redirect's header twice, with the same value: the render sets it, then the stored entry's headers are appended.
 */
const locations = (response: APIResponse): string[] =>
  response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === "location")
    .map((header) => header.value);

/** The listing not-found answer (BR-6) of a page already opened; returns the text of its one `main`. */
async function expectListingNotFound(page: Page, response: { status(): number } | null, path: string): Promise<string> {
  expect(response?.status(), path).toBe(404);
  const main = page.getByRole("main");
  await expect(main, path).toHaveCount(1);
  await expect(main.getByRole("heading", { level: 1, name: NOT_FOUND.heading }), path).toBeVisible();
  await expect(main.getByText(NOT_FOUND.message, { exact: true }), path).toBeVisible();
  await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute("content", /noindex/);
  await expect(page, path).toHaveTitle(NOT_FOUND.tabTitle);
  return (await main.innerText()).trim();
}

test.use({ trace: "off" });

test.describe("the listing page on a production build with a stub API (listing-detail E07S1-D17) @build-only @listing-build", () => {
  let stub: PublicListingStub;

  test.beforeAll(async () => {
    const apiBaseUrl = process.env.API_BASE_URL;
    if (!apiBaseUrl) throw new Error(`API_BASE_URL is not set. Run these tests with: ${COMMAND}`);
    stub = await startPublicListingStub(Number(new URL(apiBaseUrl).port));
  });

  test.afterAll(async () => {
    await stub?.close();
  });

  test("listingBuild_canonical_200IndexableStored (B-1, DP-1, DP-4, DP-6, DP-8, DP-13, DP-21, G-2)", async ({ page, request }) => {
    const response = await request.get(CANONICAL);
    expect(response.status()).toBe(200);
    expect(response.headers()["x-robots-tag"] ?? "").not.toContain("noindex");
    const raw = await response.text();
    const html = unescapeHtml(raw);
    const readsAfterFirst = stub.calls(STUB_CODES.shown);
    expect(readsAfterFirst).toBeGreaterThanOrEqual(1);

    // The head (E07S1-D13): indexable, its canonical address, the listing title, BR-8's sentence, the site's share image.
    expect(noindex(html)).toBe(false);
    const canonicalLink = /<link\b[^>]*\brel="canonical"[^>]*>/.exec(html)?.[0] ?? "";
    expect(/\bhref="([^"]*)"/.exec(canonicalLink)?.[1] ?? "").toMatch(new RegExp(`${CANONICAL}$`));
    expect(html).toContain(`<title>${STUB_LISTING.title} | 43space</title>`);
    expect(metaContent(html, "name", "description")).toBe(DESCRIPTION);
    expect(metaContent(html, "property", "og:title")).toBe(STUB_LISTING.title);
    expect(metaContent(html, "property", "og:description")).toBe(DESCRIPTION);
    expect(metaContent(html, "property", "og:site_name")).toBe("43space");
    expect(metaContent(html, "property", "og:image")).toBeTruthy();
    expect(metaContent(html, "name", "twitter:image")).toBeTruthy();
    expect(html).not.toContain("application/ld+json");

    // DP-6 as E07S3-D21 amends it: the whole answer, its RSC payload included, holds the page's dates only as it shows
    // them, dd/MM/yyyy (the date the version went live, KT-3's last confirmation, KT-1's visit), and never an ISO value.
    expect(raw).not.toContain("2026-12-03");
    expect(raw).not.toContain("2026-11-20");
    expect(raw).toContain("03/12/2026");
    expect(raw).toContain("01/12/2026");
    expect(raw).toContain("20/11/2026");

    // The stored page: a second GET reads nothing more.
    expect((await request.get(CANONICAL)).status()).toBe(200);
    expect(stub.calls(STUB_CODES.shown)).toBe(readsAfterFirst);

    // The document: one main holding the article, with no image, no button and no call link in it (the build sets no
    // company channel; the report UI is gone, E07S3-D17); every script from this origin.
    await page.goto(CANONICAL);
    const main = page.locator("main");
    await expect(main).toHaveCount(1);
    await expect(main.locator("article")).toHaveCount(1);
    await expect(main.locator("img, svg image, picture")).toHaveCount(0);
    await expect(main.locator("button")).toHaveCount(0);
    await expect(main.locator('a[href^="tel:"]')).toHaveCount(0);
    expect(raw).not.toContain("Báo cáo tin này");
    // What 43Space checked (spec 6.3): its heading, KT-2 and the warning, verbatim.
    await expect(main.getByRole("heading", { level: 2, name: CHECKS.title, exact: true })).toHaveCount(1);
    await expect(main.getByText(CHECKS.agreement, { exact: true })).toHaveCount(1);
    await expect(main.getByText(CHECKS.warning, { exact: true })).toHaveCount(1);
    const foreignScripts = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]"))
        .map((script) => script.src)
        .filter((source) => new URL(source).origin !== window.location.origin),
    );
    expect(foreignScripts).toEqual([]);
  });

  test("listingBuild_otherWordsUpperCase_308 (B-2, DP-20)", async ({ request }) => {
    const segments = [
      "nha-td-2222-2222",
      "td-2222-2222",
      `${STUB_LISTING.urlWords}-${STUB_LISTING.code}`,
    ];
    for (const segment of segments) {
      const path = `/properties/${segment}`;
      const first = await request.get(path, { maxRedirects: 0 });
      const readsAfterFirst = stub.calls(STUB_CODES.shown);
      const second = await request.get(path, { maxRedirects: 0 });

      expect(first.status(), path).toBe(308);
      expect(second.status(), path).toBe(308);
      const firstTargets = locations(first);
      expect(firstTargets.length, path).toBeGreaterThanOrEqual(1);
      expect(new Set(firstTargets.map((target) => new URL(target, "http://localhost:3000").pathname)), path).toEqual(
        new Set([CANONICAL]),
      );
      expect(new Set(locations(second)), path).toEqual(new Set(firstTargets));
      expect(stub.calls(STUB_CODES.shown), path).toBe(readsAfterFirst);
    }
  });

  test("listingBuild_apiNotFound_404NoindexSameAnswer (B-3, DP-15, DP-18)", async ({ page }) => {
    const path = "/properties/x-td-3333-3333";
    const first = await expectListingNotFound(page, await page.goto(path), path);
    const second = await expectListingNotFound(page, await page.goto(path), path);
    const withoutCode = await expectListingNotFound(page, await page.goto("/properties/khong-co-ma"), "/properties/khong-co-ma");

    expect(first).toBe(withoutCode);
    expect(second).toBe(withoutCode);
    expect(stub.calls(STUB_CODES.notFound)).toBe(1);
  });

  test("listingBuild_malformed_404NoApiRead (B-4, DP-15, DP-25)", async ({ page }) => {
    const readsBefore = stub.total();
    const texts: string[] = [];
    for (const segment of ["khong-co-ma", "placeholder", "xtd-2222-2222"]) {
      const path = `/properties/${segment}`;
      texts.push(await expectListingNotFound(page, await page.goto(path), path));
    }

    expect(new Set(texts).size).toBe(1);
    expect(stub.total()).toBe(readsBefore);
  });

  test("listingBuild_apiFailing_500RetryNeverCached (B-5, DP-16, G-4)", async ({ page }) => {
    for (const code of [STUB_CODES.serverError, STUB_CODES.rateLimited, STUB_CODES.dropped]) {
      const path = `/properties/${code.toLowerCase()}`;
      const response = await page.goto(path);

      expect(response?.status(), path).toBe(500);
      const main = page.getByRole("main");
      await expect(main.getByText(FAILURE_MESSAGE, { exact: true }), path).toBeVisible();
      await expect(main.getByRole("button", { name: "Thử lại" }), path).toBeVisible();
      await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute("content", /noindex/);
      const readsAfterFirst = stub.calls(code);
      expect(readsAfterFirst, path).toBeGreaterThanOrEqual(1);

      expect((await page.request.get(path)).status(), path).toBe(500);
      expect(stub.calls(code), path).toBeGreaterThan(readsAfterFirst);
    }
  });

  test("listingBuild_firstScreen_phoneAndDesktop (B-6, DP-3, E07S3-D13)", async ({ page }) => {
    for (const viewport of [PHONE, DESKTOP]) {
      const size = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto(CANONICAL);
      const main = page.getByRole("main");
      // The checks section repeats the KT-3 sentence, the terms the rent and the fee sentence: each is located by its
      // first match, the first screen's.
      const placeLine = main.getByText("Căn hộ chung cư · Phường Hải Châu, Đà Nẵng", { exact: true });
      const confirmed = main.getByText(CHECKS.confirmed, { exact: true }).first();
      const roomsLine = main.getByText("2 phòng ngủ · 1 phòng tắm · 65 m²", { exact: true });
      const firstScreen = [
        main.getByText("8.000.000 ₫/tháng", { exact: true }).first(),
        main.getByText("Có phí bắt buộc khác", { exact: true }).first(),
        main.getByRole("heading", { level: 1 }),
        placeLine,
        confirmed,
        roomsLine,
        main.getByRole("link", { name: TRUST_LINK, exact: true }),
      ];
      for (const part of firstScreen) {
        const box = await part.boundingBox();
        expect(box, size).not.toBeNull();
        expect(box!.y + box!.height, size).toBeLessThanOrEqual(viewport.height);
      }
      // US-1 AC-3: KT-3 between the type/place line and the rooms line.
      const [placeBox, confirmedBox, roomsBox] = await Promise.all([
        placeLine.boundingBox(),
        confirmed.boundingBox(),
        roomsLine.boundingBox(),
      ]);
      expect(confirmedBox!.y, size).toBeGreaterThan(placeBox!.y);
      expect(roomsBox!.y, size).toBeGreaterThan(confirmedBox!.y);
      // The build sets no company channel: no contact sentence and no call link (US-4 AC-3).
      await expect(main.getByText("Cần hỏi về căn này?", { exact: false }), size).toHaveCount(0);
      await expect(main.locator('a[href^="tel:"]'), size).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, size).toBeLessThanOrEqual(0);
    }
  });

  test("listingBuild_trustPolicy_200IndexableNoListing (B-8, E07S3-D15, D22, S3-AC-24)", async ({ page, request }) => {
    const readsBefore = stub.total();
    const response = await request.get(TRUST_POLICY.path);
    expect(response.status()).toBe(200);
    expect(response.headers()["x-robots-tag"] ?? "").not.toContain("noindex");
    const raw = await response.text();
    const html = unescapeHtml(raw);

    // The head: the page's own title, then the site's suffix, whatever site.ts holds (E07S3-D22); its canonical
    // address; indexable.
    expect(html).toMatch(/<title>Chính sách niềm tin \| [^<|]+<\/title>/);
    const canonicalLink = /<link\b[^>]*\brel="canonical"[^>]*>/.exec(html)?.[0] ?? "";
    expect(/\bhref="([^"]*)"/.exec(canonicalLink)?.[1] ?? "").toMatch(/\/trust-policy$/);
    expect(noindex(html)).toBe(false);

    // No listing in the whole answer: no code, none of the stub's values (not its bare numbers: the page's own texts,
    // its markup and the root messages hold digits), and no report entry.
    expect(raw).not.toContain("TD-");
    const listingValues = [
      STUB_LISTING.title,
      STUB_LISTING.description.split("\n")[0],
      "8.000.000",
      "3.500",
      "Tiền điện",
      "Hải Châu",
      "2026-12-01",
      "01/12/2026",
      "2026-12-03",
      "03/12/2026",
    ];
    for (const value of listingValues) expect(raw, value).not.toContain(value);
    expect(raw).not.toContain("Báo cáo tin này");

    // The document: the title, then exactly the parts of the unset state in BR-13's order (an extra heading, part 7's
    // included, is red), part 5 in its unset form, the version line, and 43Space, never Sunvibe (S3-AC-24).
    await page.goto(TRUST_POLICY.path);
    const main = page.locator("main");
    await expect(main).toHaveCount(1);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(TRUST_POLICY.title);
    await expect(main.locator("h2")).toHaveText([...TRUST_POLICY.parts]);
    await expect(main.getByText(TRUST_POLICY.reportUnset, { exact: true })).toHaveCount(1);
    await expect(main.getByText(TRUST_POLICY.version, { exact: true })).toHaveCount(1);
    expect(await main.innerText()).not.toContain("Sunvibe");

    // A static page built from build-time values: the request reads no listing.
    expect(stub.total()).toBe(readsBefore);
  });

  test("listingBuild_hintCookie_sameStoredPage (B-7, DP-1, DP-24)", async ({ request }) => {
    const readsBefore = stub.calls(STUB_CODES.shown);
    const guest = await request.get(CANONICAL);
    const signedIn = await request.get(CANONICAL, { headers: { cookie: HINT_COOKIE } });

    expect(guest.status()).toBe(200);
    expect(signedIn.status()).toBe(200);
    const guestHtml = await guest.text();
    const signedInHtml = await signedIn.text();
    expect(signedInHtml).toBe(guestHtml);
    expect(stub.calls(STUB_CODES.shown)).toBe(readsBefore);
    for (const html of [guestHtml, signedInHtml]) {
      expect(html).not.toContain(LOG_IN);
      expect(html).not.toContain(ACCOUNT);
    }
  });
});
