import { type APIRequestContext, type APIResponse, expect, type Locator, type Page, test } from "@playwright/test";

import { type ListAnswer, type PublicListingStub, startPublicListingStub } from "./support/public-listing-stub";

// listing-search E07-S13 (spec E07S13-D2, D3, D4, D15, D19, D20; AC-1 to AC-7, AC-9, AC-11): the home page section of
// shown listings on a production build, reading the stub's list path (e2e/support/public-listing-stub.ts) on the port of
// API_BASE_URL, with the service key and the visitor IP header of E07S13-D15. Run with exactly:
//
//   E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 LISTING_READ_SERVICE_KEY=e2e-stub-key LISTING_READ_VISITOR_IP_HEADER=x-real-ip npm run e2e -- --grep @home-listings-build
//
// Tagged @build-only @home-listings-build, never @production: the CI job that runs --grep @production builds without the
// switch and must not select it. Without API_BASE_URL or LISTING_READ_SERVICE_KEY it fails in beforeAll, naming that
// command (no skip). One worker in file order (playwright.config.ts): each test sets the stub's next list answers first.
// The cards' codes are none of the detail stub's five; the one detail opening is TD-7777-7777, which the detail path
// answers 404. It signs nobody in; the only cookie is the throwaway sign-in hint.
//
// Readings (plan E07S13-P12): DOM, the rendered page read inside #home-listings; VISIBLE, the whole page; RAW, a
// request.get read to its end, for the status, the headers, the head and the absence of a text; STUB, the stub's list
// records, read after the opening's state shows. Texts and links are never read from the raw answer: its page data
// holds every message.

const COMMAND =
  "E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 LISTING_READ_SERVICE_KEY=e2e-stub-key LISTING_READ_VISITOR_IP_HEADER=x-real-ip npm run e2e -- --grep @home-listings-build";

/** The key of the run's command: it must never reach an answer. */
const STUB_KEY = "e2e-stub-key";
/** The trusted visitor IP header of a RAW read, and a forged X-Forwarded-For the web server must never forward. */
const RAW_HEADERS = { "x-real-ip": "198.51.100.23", "x-forwarded-for": "203.0.113.99" };
/** The sign-in hint cookie of a production build (browser-cookies.ts). */
const HINT_COOKIE = "__Host-sv_signed_in=throwaway-generation";

const ORDER = "Xếp theo: Ngày xác nhận gần nhất";
const EMPTY = "Hiện chưa có tin cho thuê nào.";
const FAILED = "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.";
const PAST_END = "Trang này không còn tin.";
const CAP_NOTE = "Chỉ xem được 1.000 tin đầu ở đây.";
const NOT_FOUND_HEADING = "Không tìm thấy tin đăng";
/** src/config/site.ts:19, copied: no e2e file imports from src. */
const SITE_TITLE = "Sunvibe | Thuê và cho thuê bất động sản";
/** The first assertion of an opening waits for the hole: the read may take up to 10 s (BR-16). */
const SETTLE = { timeout: 15_000 };

type StubCard = {
  code: string;
  urlWords: string;
  title: string;
  monthlyRent: { amount: number; currency: "VND"; unit: "MONTH" };
  [field: string]: unknown;
};

/** A card of the list answer (ListingPublicCard) with the given code, words, title and rent. */
function card(code: string, urlWords: string, title: string, rent: number): StubCard {
  return {
    code,
    urlWords,
    propertyType: "APARTMENT",
    provinceName: "Đà Nẵng",
    wardName: "Hải Châu",
    wardType: "WARD",
    bedrooms: 2,
    bathrooms: 1,
    areaSqm: 65,
    monthlyRent: { amount: rent, currency: "VND", unit: "MONTH" },
    mandatoryFees: [],
    title,
    lastConfirmedOn: "2026-12-03",
  };
}

const X = card("TD-8888-8888", "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau", "Căn hộ gần cầu Rồng, nhiều nắng", 7_500_000);
const DETAIL = card("TD-7777-7777", "nha-nguyen-can-3-phong-ngu-phuong-hai-chau", "Nhà nguyên căn gần chợ Hàn", 12_000_000);
const LEFT_OUT = card("TD-9999-9999", "", "Phòng gần biển Mỹ Khê", 4_200_000);
/** Answer A: three cards, TD-7777-7777 among them, and X at rent r1. */
const SHOWN = [X, DETAIL, LEFT_OUT];
/** X's rent in answer B (r2), a rent no other card has. */
const R2 = 9_100_000;

const rentText = (amount: number): string => `${new Intl.NumberFormat("vi-VN").format(amount)} ₫/tháng`;
const hrefOf = (item: StubCard): string => `/properties/${item.urlWords ? `${item.urlWords}-` : ""}${item.code.toLowerCase()}`;
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Twenty cards of distinct valid codes, none of the detail stub's (TD-B?BB-BBBB). */
function twentyCards(): StubCard[] {
  const letters = "ACDEFGHJKLMNPQRSTUVW";
  return Array.from({ length: 20 }, (_, index) =>
    card(`TD-B${letters[index]}BB-BBBB`, "nha-nguyen-can", `Tin thứ ${index + 1} của trang cuối`, 5_000_000 + index * 100_000),
  );
}

function ok(cards: StubCard[], count = cards.length, extra: { countCapped?: boolean; hasNext?: boolean } = {}): ListAnswer {
  return { status: 200, body: { cards, count, countCapped: false, hasNext: false, ...extra } };
}

const errorAnswer = (status: number, code: string): ListAnswer => ({
  status,
  body: { code, message: "Stub failure.", errors: [], correlationId: "stub" },
});

/** Undoes the HTML escaping React applies to text and attribute values. */
const unescapeHtml = (text: string): string =>
  text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** A RAW read: the trusted visitor IP and a forged X-Forwarded-For, the answer read to its end. */
async function raw(request: APIRequestContext, path: string): Promise<{ response: APIResponse; text: string }> {
  const response = await request.get(path, { headers: RAW_HEADERS });
  return { response, text: await response.text() };
}

/** The href of the canonical link of an HTML text, or null. */
function canonicalHref(html: string): string | null {
  const link = /<link\b[^>]*\brel="canonical"[^>]*>/.exec(html)?.[0];
  return link ? (/\bhref="([^"]*)"/.exec(link)?.[1] ?? null) : null;
}

function homeListings(page: Page): Locator {
  return page.locator("#home-listings");
}

function cardLinks(block: Locator): Locator {
  return block.locator('a[href^="/properties/"]');
}

/** The [href, text] of each card link, in document order. */
async function linkTexts(links: Locator): Promise<Array<[string, string]>> {
  return links.evaluateAll((elements) =>
    elements.map((element): [string, string] => [element.getAttribute("href") ?? "", element.textContent ?? ""]),
  );
}

/** The links the block may hold: the cards, its own pages, and the trust policy page (listing-detail E07S3-D16). */
const ALLOWED = [
  /^\/properties\/([a-z0-9]+(-[a-z0-9]+)*-)?td-[2-9a-hj-np-z]{4}-[2-9a-hj-np-z]{4}$/,
  /^\/#home-listings$/,
  /^\/\?page=([2-9]|[1-4][0-9]|50)#home-listings$/,
  /^\/trust-policy$/,
  /^\/rentals\/long-term$/,
];

test.use({ trace: "off" });

test.describe("the home list on a production build with a stub API (listing-search E07S13-D20) @build-only @home-listings-build", () => {
  let stub: PublicListingStub;

  test.beforeAll(async () => {
    const apiBaseUrl = process.env.API_BASE_URL;
    if (!apiBaseUrl || !process.env.LISTING_READ_SERVICE_KEY) {
      throw new Error(`API_BASE_URL or LISTING_READ_SERVICE_KEY is not set. Run these tests with: ${COMMAND}`);
    }
    stub = await startPublicListingStub(Number(new URL(apiBaseUrl).port));
  });

  test.afterAll(async () => {
    await stub?.close();
  });

  test("homeListingsBuild_shown_sameCardsWithAndWithoutHint (AC-1, AC-2)", async ({ page }) => {
    stub.setListAnswers([ok(SHOWN)]);
    const block = homeListings(page);
    const links = cardLinks(block);

    // (1) the answer's status.
    expect((await page.goto("/"))?.status(), "(1) status of /").toBe(200);
    // (2) DOM: three card links, holding the stub's titles in the stub's order.
    await expect(links, "(2) three card links").toHaveText(
      SHOWN.map((item) => new RegExp(escapeRegExp(item.title))),
      SETTLE,
    );
    // (3) DOM: the card href.
    expect(
      await links.evaluateAll((elements) => elements.map((element) => element.getAttribute("href"))),
      "(3) the card href",
    ).toEqual(SHOWN.map(hrefOf));
    // (4) DOM: each card's title and rent, each the whole text of its own element inside the card link.
    for (const [index, item] of SHOWN.entries()) {
      await expect(links.nth(index).getByText(item.title, { exact: true }), `(4) title ${item.code}`).toBeVisible();
      await expect(links.nth(index).getByText(rentText(item.monthlyRent.amount), { exact: true }), `(4) rent ${item.code}`).toBeVisible();
    }
    const guest = await linkTexts(links);

    // (5) with the sign-in hint: the same cards.
    await page.setExtraHTTPHeaders({ cookie: HINT_COOKIE });
    expect((await page.goto("/"))?.status(), "(5) status of / with the hint").toBe(200);
    await expect(links, "(5) three card links with the hint").toHaveCount(3, SETTLE);
    expect(await linkTexts(links), "(5) the same cards with the hint").toEqual(guest);
  });

  test("homeListingsBuild_emptyAndPastEnd_sentencesAndFirstPageLink (AC-5)", async ({ page }) => {
    const block = homeListings(page);

    stub.setListAnswers([ok([], 0)]);
    await page.goto("/");
    // (1) DOM: the empty sentence.
    await expect(block.getByText(EMPTY, { exact: true }), "(1) the empty sentence").toBeVisible(SETTLE);
    // (2) DOM, after (1): no card link and no pager.
    await expect(cardLinks(block), "(2) no card link").toHaveCount(0);
    await expect(block.getByRole("navigation", { name: "Các trang tin cho thuê" }), "(2) no pager").toHaveCount(0);

    stub.setListAnswers([ok([], 25)]);
    await page.goto("/?page=3");
    // (3) DOM: the count line, the past-end sentence and "Về trang đầu".
    await expect(block.getByText(`25 tin · ${ORDER}`, { exact: true }), "(3) the count line").toBeVisible(SETTLE);
    await expect(block.getByText(PAST_END, { exact: true }), "(3) the past-end sentence").toBeVisible();
    await expect(block.getByRole("link", { name: "Về trang đầu" }), "(3) the first page link").toHaveAttribute(
      "href",
      "/#home-listings",
    );
  });

  test("homeListingsBuild_page50Capped_capNoteNoNext (AC-3)", async ({ page }) => {
    stub.setListAnswers([ok(twentyCards(), 1000, { countCapped: true })]);
    const block = homeListings(page);
    await page.goto("/?page=50");

    // (1) DOM: the capped count line.
    await expect(block.getByText(`Hơn 1.000 tin · ${ORDER}`, { exact: true }), "(1) the count line").toBeVisible(SETTLE);
    // (2) DOM: 20 card links.
    await expect(cardLinks(block), "(2) 20 card links").toHaveCount(20);
    // (3) DOM: the cap note.
    await expect(block.getByText(CAP_NOTE, { exact: true }), "(3) the cap note").toBeVisible();
    // (4) DOM, after (3): no "Trang sau" (the shared Pagination renders it as the whole text of its link or span).
    await expect(block.getByText("Trang sau", { exact: true }), "(4) no next end").toHaveCount(0);
  });

  test("homeListingsBuild_pageParam_firstValidValueRead (E07S13-D2)", async ({ request }) => {
    stub.setListAnswers([ok(SHOWN)]);

    // (1) RAW then STUB: the first valid value of page.
    await raw(request, "/?page=abc&page=02");
    expect(stub.listRecords().at(-1)?.query, "(1) the page=2 read").toBe("page=2");
    // (2) RAW then STUB: other parameters are not read; page 1.
    await raw(request, "/?type=APARTMENT&area=x");
    expect(stub.listRecords().at(-1)?.query, "(2) the page=1 read").toBe("page=1");
  });

  test("homeListingsBuild_failures_200WithFailureSentence (AC-6, BR-16)", async ({ page }) => {
    const unusable = ok(
      Array.from({ length: 21 }, (_, index) => card(`TD-C${"ADEFGHJKLMNPQRSTUVWXY"[index]}CC-CCCC`, "", `Tin ${index}`, 5_000_000)),
      21,
    );
    const failures: Array<[string, ListAnswer]> = [
      ["500", errorAnswer(500, "INTERNAL_ERROR")],
      ["429", errorAnswer(429, "RATE_LIMITED")],
      ["21 cards", unusable],
      ["dropped", "drop"],
    ];
    const block = homeListings(page);
    for (const [name, answer] of failures) {
      stub.setListAnswers([answer]);
      const response = await page.goto("/");

      // (1) the answer's status.
      expect(response?.status(), `(1) status, ${name}`).toBe(200);
      // (2) DOM: the failure sentence.
      await expect(block.getByText(FAILED, { exact: true }), `(2) the failure sentence, ${name}`).toBeVisible(SETTLE);
      // (3) DOM: "Thử lại".
      await expect(block.getByRole("link", { name: "Thử lại" }), `(3) the retry link, ${name}`).toBeVisible();
      // (4) DOM, after (2): no card, no count line (a part of its one <p>, so not exact) and no empty sentence.
      await expect(cardLinks(block), `(4) no card link, ${name}`).toHaveCount(0);
      await expect(block.getByText(ORDER), `(4) no count line, ${name}`).toHaveCount(0);
      await expect(block.getByText(EMPTY, { exact: true }), `(4) no empty sentence, ${name}`).toHaveCount(0);
    }
  });

  test("homeListingsBuild_retry_oneMoreReadShowsCards (AC-6)", async ({ page }) => {
    stub.setListAnswers([errorAnswer(500, "INTERNAL_ERROR"), ok([X, DETAIL])]);
    const block = homeListings(page);
    await page.goto("/?type=APARTMENT");

    // (1) DOM: the failure sentence.
    await expect(block.getByText(FAILED, { exact: true }), "(1) the failure sentence").toBeVisible(SETTLE);
    // (2) DOM: the retry href, the address being viewed without a fragment.
    const retry = block.getByRole("link", { name: "Thử lại" });
    await expect(retry, "(2) the retry href").toHaveAttribute("href", "/?type=APARTMENT");
    const readsBefore = stub.listReads();

    // (3) DOM, after the click: two cards, then no failure sentence.
    await retry.click();
    await expect(cardLinks(block), "(3) two card links").toHaveCount(2, SETTLE);
    await expect(block.getByText(FAILED, { exact: true }), "(3) no failure sentence").toHaveCount(0);
    // (4) STUB, after (3): exactly one more list read.
    expect(stub.listReads(), "(4) one more read").toBe(readsBefore + 1);
  });

  test("homeListingsBuild_eachOpening_readsOnceShowsChange (AC-7)", async ({ page }) => {
    const block = homeListings(page);
    const links = cardLinks(block);

    stub.setListAnswers([ok(SHOWN)]);
    const readsBeforeA = stub.listReads();
    await page.goto("/");
    // (1) DOM: A's three card links, in A's order.
    await expect(links, "(1) A's cards").toHaveText(
      SHOWN.map((item) => new RegExp(escapeRegExp(item.title))),
      SETTLE,
    );
    // (2) STUB, after (1): one read per opening.
    expect(stub.listReads(), "(2) one read per opening").toBe(readsBeforeA + 1);

    stub.setListAnswers([ok([{ ...X, monthlyRent: { ...X.monthlyRent, amount: R2 } }, DETAIL])]);
    const readsBeforeB = stub.listReads();
    await page.goto("/");
    // (3) DOM: X shows the new rent, then the left-out card is gone.
    await expect(
      block.locator(`a[href="${hrefOf(X)}"]`).getByText(rentText(R2), { exact: true }),
      "(3) the new rent",
    ).toBeVisible(SETTLE);
    await expect(block.locator(`a[href="${hrefOf(LEFT_OUT)}"]`), "(3) the left-out card").toHaveCount(0);
    // (4) STUB, after (3): again one read.
    expect(stub.listReads(), "(4) one read per opening").toBe(readsBeforeB + 1);

    // (5) DOM: the card's listing page, which the detail path answers 404.
    const response = await page.goto(hrefOf(DETAIL));
    expect(response?.status(), "(5) status of the listing page").toBe(404);
    await expect(
      page.getByRole("main").getByRole("heading", { level: 1, name: NOT_FOUND_HEADING }),
      "(5) the not-found heading",
    ).toBeVisible();
  });

  test("homeListingsBuild_headAndLinks_canonicalPrerenderAllowedLinks (AC-4, AC-9)", async ({ page, request }) => {
    stub.setListAnswers([ok(SHOWN)]);
    const home = await raw(request, "/");

    // (1) RAW: the shell is prerendered.
    expect(home.response.headers()["x-nextjs-prerender"], "(1) x-nextjs-prerender").toBe("1");
    // (2) RAW head: the canonical of /.
    const html = unescapeHtml(home.text);
    const canonical = new URL(canonicalHref(html) ?? "about:blank");
    expect([canonical.origin, canonical.pathname], "(2) the canonical").toEqual(["https://www.sunvibe.vn", "/"]);
    // (3) RAW head: ?page=2 has the same canonical.
    const second = unescapeHtml((await raw(request, "/?page=2")).text);
    expect(canonicalHref(second), "(3) the canonical of ?page=2").toBe(canonicalHref(html));
    // (4) RAW head: the site's title.
    expect(html, "(4) the title").toContain(`<title>${SITE_TITLE}</title>`);
    // (5) RAW: no structured data.
    expect(home.text, "(5) no structured data").not.toContain("application/ld+json");

    // (6) DOM: in three states, every link of the block is in the allowed set.
    const block = homeListings(page);
    const states: Array<[string, ListAnswer, Locator, string]> = [
      ["/", ok(SHOWN), cardLinks(block).first(), "/"],
      ["/?page=3", ok([], 25), block.getByText(PAST_END, { exact: true }), "/?page=3"],
      ["/", errorAnswer(500, "INTERNAL_ERROR"), block.getByText(FAILED, { exact: true }), "/"],
    ];
    for (const [path, answer, shown, retryHref] of states) {
      stub.setListAnswers([answer]);
      await page.goto(path);
      await expect(shown, `(6) the state of ${path}`).toBeVisible(SETTLE);
      const hrefs = await block.locator("a[href]").evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("href") ?? ""),
      );
      expect(hrefs.length, `(6) links of ${path}`).toBeGreaterThan(0);
      for (const href of hrefs) {
        expect(ALLOWED.some((pattern) => pattern.test(href)) || href === retryHref, `(6) ${href} of ${path}`).toBe(true);
      }
    }
  });

  test("homeListingsBuild_keyAndVisitorIp_neverForwardedFor (AC-11, E07S13-D15)", async ({ request }) => {
    stub.setListAnswers([ok(SHOWN)]);
    const home = await raw(request, "/");
    const record = stub.listRecords().at(-1);

    // (1) STUB: the key came.
    expect(record?.keyPresent, "(1) the key").toBe(true);
    // (2) STUB: the visitor IP of the trusted header.
    expect(record?.visitorIp, "(2) the visitor IP").toBe("198.51.100.23");
    // (3) STUB: no X-Forwarded-For came.
    expect(record?.forwardedForCame, "(3) no X-Forwarded-For").toBe(false);
    // (4) RAW: the key is nowhere in the answer, its HTML or its scripts.
    expect(home.text, "(4) the key in the answer").not.toContain(STUB_KEY);
    expect(unescapeHtml(home.text), "(4) the key in the HTML").not.toContain(STUB_KEY);
    const scripts = [...home.text.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => unescapeHtml(match[1]));
    expect(scripts.length, "(4) the page's scripts").toBeGreaterThan(0);
    for (const source of scripts) {
      expect(await (await request.get(source)).text(), `(4) the key in ${source}`).not.toContain(STUB_KEY);
    }
  });

  test("homeListingsBuild_gridColumnsAndKeyboard (HOME-V9 AC-B8, AC-B9)", async ({ page }) => {
    // marketing-landing home V9-19 spec 2.4: one, two and three columns at 375, 820 and 1000 px, with a count above 20
    // so the pager shows; then Tab from the account line reaches the trust link, the first card, and after the cards
    // the first page link.
    const cards = twentyCards();
    const block = homeListings(page);
    for (const [width, columns] of [
      [375, 1],
      [820, 2],
      [1000, 3],
    ] as const) {
      stub.setListAnswers([ok(cards, 142, { hasNext: true })]);
      await page.setViewportSize({ width, height: 900 });
      expect((await page.goto("/"))?.status(), `status of / at ${width}px`).toBe(200);
      await expect(cardLinks(block), `20 cards at ${width}px`).toHaveCount(20, SETTLE);
      const lefts = await block
        .locator("ul")
        .first()
        .locator(":scope > li")
        .evaluateAll((items) => [...new Set(items.map((item) => Math.round(item.getBoundingClientRect().left)))]);
      expect(lefts, `columns at ${width}px`).toHaveLength(columns);
    }

    const isFocused = (target: Locator) => target.evaluate((element) => element === document.activeElement);
    await page.getByRole("link", { name: "đăng nhập", exact: true }).focus();
    await page.keyboard.press("Tab");
    expect(await isFocused(block.getByRole("link", { name: "43space kiểm tra những gì?", exact: true })), "the trust link").toBe(true);
    await page.keyboard.press("Tab");
    expect(await isFocused(cardLinks(block).first()), "the first card").toBe(true);
    for (let press = 1; press < cards.length; press += 1) await page.keyboard.press("Tab");
    expect(await isFocused(cardLinks(block).last()), "the last card").toBe(true);
    await page.keyboard.press("Tab");
    const pager = block.getByRole("navigation", { name: "Các trang tin cho thuê" });
    expect(await isFocused(pager.getByRole("link").first()), "the first page link").toBe(true);
  });
});
