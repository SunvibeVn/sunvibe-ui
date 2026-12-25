import { type APIRequestContext, type APIResponse, expect, type Locator, type Page, test } from "@playwright/test";

import { expectHydrated, isPageScript } from "./support/hydration";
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

/** The label of the results row's order box (listing-search E07-S9 spec 3.4). */
const ORDER = "Sắp xếp:";
const EMPTY = "Hiện chưa có tin cho thuê nào.";
const NO_MATCH = "Chưa có căn hộ phù hợp. Hãy thử khu vực hoặc mức giá khác.";
const CAP_NARROW = "Hãy chọn khu vực hoặc khoảng giá để thu hẹp.";
const PAGES = "Phân trang căn hộ";
const FAILED = "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.";
const PAST_END = "Trang này không còn tin.";
const CAP_NOTE = "Chỉ xem được 1.000 tin đầu ở đây.";
const NOT_FOUND_HEADING = "Không tìm thấy tin đăng";
/** `siteConfig.title`, copied: no e2e file imports from src. */
const SITE_TITLE = "43space | Thuê và cho thuê bất động sản";
/** The first assertion of an opening waits for the hole: the read may take up to 10 s (BR-16). */
const SETTLE = { timeout: 15_000 };

/** The catalog of every database today (listing-search E07-S9 spec 7.8): province 48 and its wards. */
const PROVINCES: ListAnswer = { status: 200, body: [{ code: "48", name: "Đà Nẵng" }] };
const WARDS_48: ListAnswer = {
  status: 200,
  body: [
    { code: "20194", name: "Thanh Bình", type: "WARD" },
    { code: "20242", name: "Hải Châu", type: "WARD" },
  ],
};
const TITLE = "Tin cho thuê";
const TRUST_LINK = "43space kiểm tra những gì?";
const LOADING = "Đang tải danh sách tin…";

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
    noSharedLandlord: false,
    flexibleHours: false,
    petsAllowed: false,
  };
}

const X = card("TD-8888-8888", "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau", "Căn hộ gần cầu Rồng, nhiều nắng", 7_500_000);
const DETAIL = card("TD-7777-7777", "nha-nguyen-can-3-phong-ngu-phuong-hai-chau", "Nhà nguyên căn gần chợ Hàn", 12_000_000);
const LEFT_OUT = card("TD-9999-9999", "", "Phòng gần biển Mỹ Khê", 4_200_000);
/** Answer A: three cards, TD-7777-7777 among them, and X at rent r1. */
const SHOWN = [X, DETAIL, LEFT_OUT];
/** X's rent in answer B (r2), a rent no other card has. */
const R2 = 9_100_000;

/** The card's rent (listing-search E07-S9 spec 3.8): all digits with commas, then its unit. */
const rentText = (amount: number): string => `${new Intl.NumberFormat("en-US").format(amount)} vnd/tháng`;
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

/** The title link of each card: a card has three links to its listing, one of them in its heading (spec 3.8). */
function cardLinks(block: Locator): Locator {
  return block.locator(':is(h2, h3) > a[href^="/properties/"]');
}

/** The [href, text] of each card link, in document order. */
async function linkTexts(links: Locator): Promise<Array<[string, string]>> {
  return links.evaluateAll((elements) =>
    elements.map((element): [string, string] => [element.getAttribute("href") ?? "", element.textContent ?? ""]),
  );
}

/** The card that holds the title link of `item`. */
function cardOf(block: Locator, item: StubCard): Locator {
  return block.locator("article").filter({ has: block.page().locator(`:is(h2, h3) > a[href="${hrefOf(item)}"]`) });
}

/** The names of a home address, in the order of listing-search E07-S9 spec 3.1. */
const HOME_NAMES = ["ward", "province", "rent-from", "rent-to", "sort", "page"];

/** A page of a home search with the block's fragment: only the names of spec 3.1, each once, in their order. */
function isHomeAddress(href: string): boolean {
  const match = /^\/(?:\?([^#]+))?#home-listings$/.exec(href);
  if (match === null) return false;
  const at = [...new URLSearchParams(match[1] ?? "")].map(([name]) => HOME_NAMES.indexOf(name));
  return at.every((index, position) => index !== -1 && (position === 0 || at[position - 1] < index));
}

/** The links the block may hold: the cards, the pages of its search, and the trust policy page (listing-detail E07S3-D16). */
const ALLOWED = [/^\/properties\/([a-z0-9]+(-[a-z0-9]+)*-)?td-[2-9a-hj-np-z]{4}-[2-9a-hj-np-z]{4}$/, /^\/trust-policy$/];
const allowedHref = (href: string): boolean => ALLOWED.some((pattern) => pattern.test(href)) || isHomeAddress(href);

/** Holds the browser's own requests whose address `matches` until the returned function is called (spec 7.8). */
async function hold(page: Page, matches: (url: URL) => boolean): Promise<() => void> {
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(matches, async (route) => {
    await released;
    // A step that a later step replaced may have been given up by the browser meanwhile: nothing is left to continue.
    await route.continue().catch(() => {});
  });
  return release;
}

/** The list queries the stub got since `before`, each as its names and values. */
function listQueries(stub: PublicListingStub, before: number): Array<Record<string, string>> {
  return stub
    .listRecords()
    .slice(before)
    .map((record) => Object.fromEntries(new URLSearchParams(record.query)));
}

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

  // The home page reads the catalog for the form and the block (listing-search E07-S9 spec 3.5).
  test.beforeEach(() => {
    stub.setProvincesAnswer(PROVINCES);
    stub.setWardsAnswer("48", WARDS_48);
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
    // (4) DOM: each card's title, the whole text of its title link, and its rent, the whole text of its own element in
    // the card (listing-search E07-S9 spec 3.8).
    for (const [index, item] of SHOWN.entries()) {
      await expect(links.nth(index).getByText(item.title, { exact: true }), `(4) title ${item.code}`).toBeVisible();
      await expect(cardOf(block, item).getByText(rentText(item.monthlyRent.amount), { exact: true }), `(4) rent ${item.code}`).toBeVisible();
    }
    const guest = await linkTexts(links);

    // (5) with the sign-in hint: the same cards.
    await page.setExtraHTTPHeaders({ cookie: HINT_COOKIE });
    expect((await page.goto("/"))?.status(), "(5) status of / with the hint").toBe(200);
    await expect(links, "(5) three card links with the hint").toHaveCount(3, SETTLE);
    expect(await linkTexts(links), "(5) the same cards with the hint").toEqual(guest);
  });

  // Replaces homeListingsBuild_emptyAndPastEnd_sentencesAndFirstPageLink (listing-search E07-S9 spec 3.4; S9-AC-44,
  // S9-AC-45, S9-AC-46; US-11 AC-4, BR-16).
  test("homeListingsBuild_emptyNoMatchAndPastEnd_sentences (AC-5)", async ({ page }) => {
    const block = homeListings(page);
    const order = block.getByLabel(ORDER, { exact: true });

    stub.setListAnswers([ok([], 0)]);
    await page.goto("/");
    // (1) DOM: the results row with 0, its order box disabled, and the empty sentence; no "Xóa bộ lọc".
    await expect(block.getByText(EMPTY, { exact: true }), "(1) the empty sentence").toBeVisible(SETTLE);
    await expect(block.getByText("Tìm thấy 0 căn hộ", { exact: true }), "(1) the row with 0").toBeVisible();
    await expect(order, "(1) the order box disabled").toBeDisabled();
    await expect(block.getByRole("button", { name: "Xóa bộ lọc" }), "(1) no clear").toHaveCount(0);
    // (2) DOM, after (1): no card link and no pager.
    await expect(cardLinks(block), "(2) no card link").toHaveCount(0);
    await expect(block.getByRole("navigation", { name: PAGES }), "(2) no pager").toHaveCount(0);

    // (3) DOM: no match, with an area and a range applied: the row with 0, the sentence and "Xóa bộ lọc" twice.
    stub.setListAnswers([ok([], 0)]);
    await page.goto("/?ward=20194&rent-from=5000000&rent-to=7999999");
    await expect(block.getByText(NO_MATCH, { exact: true }), "(3) the no-match sentence").toBeVisible(SETTLE);
    await expect(block.getByText("Tìm thấy 0 căn hộ", { exact: true }), "(3) the row with 0").toBeVisible();
    await expect(order, "(3) the order box disabled").toBeDisabled();
    await expect(block.getByRole("button", { name: "Xóa bộ lọc" }), "(3) two clears").toHaveCount(2);
    await expect(block.getByText(EMPTY, { exact: true }), "(3) no empty sentence").toHaveCount(0);

    stub.setListAnswers([ok([], 25)]);
    await page.goto("/?page=3");
    // (4) DOM: the results row, the past-end sentence and "Về trang đầu".
    await expect(block.getByText("Tìm thấy 25 căn hộ", { exact: true }), "(4) the row").toBeVisible(SETTLE);
    await expect(block.getByText(PAST_END, { exact: true }), "(4) the past-end sentence").toBeVisible();
    await expect(block.getByRole("link", { name: "Về trang đầu" }), "(4) the first page link").toHaveAttribute(
      "href",
      "/#home-listings",
    );
  });

  test("homeListingsBuild_page50Capped_capNoteNoNext (AC-3)", async ({ page }) => {
    stub.setListAnswers([ok(twentyCards(), 1000, { countCapped: true })]);
    const block = homeListings(page);
    await page.goto("/?page=50");

    // (1) DOM: the capped count of the results row.
    await expect(block.getByText("Tìm thấy hơn 1.000 căn hộ", { exact: true }), "(1) the count").toBeVisible(SETTLE);
    // (2) DOM: 20 card links.
    await expect(cardLinks(block), "(2) 20 card links").toHaveCount(20);
    // (3) DOM: the cap note, and the advice to narrow while no box is applied (listing-search E07-S9 spec 3.4).
    await expect(block.getByText(CAP_NOTE, { exact: true }), "(3) the cap note").toBeVisible();
    await expect(block.getByText(CAP_NARROW, { exact: true }), "(3) the advice").toBeVisible();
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
    const failures: Array<[string, ListAnswer, () => void]> = [
      ["500", errorAnswer(500, "INTERNAL_ERROR"), () => {}],
      ["429", errorAnswer(429, "RATE_LIMITED"), () => {}],
      ["21 cards", unusable, () => {}],
      ["dropped", "drop", () => {}],
      // listing-search E07-S9 spec 3.5: a catalog that cannot be read fails the block as well, the list read whole.
      ["catalog 500", ok(SHOWN), () => stub.setProvincesAnswer(errorAnswer(500, "INTERNAL_ERROR"))],
    ];
    const block = homeListings(page);
    for (const [name, answer, setUp] of failures) {
      stub.setListAnswers([answer]);
      setUp();
      const response = await page.goto("/");

      // (1) the answer's status.
      expect(response?.status(), `(1) status, ${name}`).toBe(200);
      // (2) DOM: the failure sentence.
      await expect(block.getByText(FAILED, { exact: true }), `(2) the failure sentence, ${name}`).toBeVisible(SETTLE);
      // (3) DOM: "Thử lại".
      await expect(block.getByRole("link", { name: "Thử lại" }), `(3) the retry link, ${name}`).toBeVisible();
      // (4) DOM, after (2): no card, no results row ("Sắp xếp:" and the count) and no empty sentence.
      await expect(cardLinks(block), `(4) no card link, ${name}`).toHaveCount(0);
      await expect(block.getByText(ORDER), `(4) no order box, ${name}`).toHaveCount(0);
      await expect(block.getByText(/^Tìm thấy/), `(4) no count, ${name}`).toHaveCount(0);
      await expect(block.getByText(EMPTY, { exact: true }), `(4) no empty sentence, ${name}`).toHaveCount(0);
    }
    stub.setProvincesAnswer(PROVINCES);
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

    // The catalog of one opening is read once, for the form and the block both (listing-search E07-S9 spec 3.5).
    const ONE_CATALOG = ["/api/v1/public/provinces", "/api/v1/public/provinces/48/wards"];
    stub.setListAnswers([ok(SHOWN)]);
    const readsBeforeA = stub.listReads();
    const catalogBeforeA = stub.catalogReads().length;
    await page.goto("/");
    // (1) DOM: A's three card links, in A's order.
    await expect(links, "(1) A's cards").toHaveText(
      SHOWN.map((item) => new RegExp(escapeRegExp(item.title))),
      SETTLE,
    );
    await expect(page.getByLabel("Khu vực", { exact: true }), "(1) the form").toBeVisible();
    // (2) STUB, after (1): one read per opening, and one catalog.
    expect(stub.listReads(), "(2) one read per opening").toBe(readsBeforeA + 1);
    expect(stub.catalogReads().slice(catalogBeforeA).map((record) => record.path), "(2) one catalog").toEqual(ONE_CATALOG);

    stub.setListAnswers([ok([{ ...X, monthlyRent: { ...X.monthlyRent, amount: R2 } }, DETAIL])]);
    const readsBeforeB = stub.listReads();
    const catalogBeforeB = stub.catalogReads().length;
    await page.goto("/");
    // (3) DOM: X shows the new rent in its card, then the left-out card is gone.
    await expect(cardOf(block, X).getByText(rentText(R2), { exact: true }), "(3) the new rent").toBeVisible(SETTLE);
    await expect(block.locator(`a[href="${hrefOf(LEFT_OUT)}"]`), "(3) the left-out card").toHaveCount(0);
    await expect(page.getByLabel("Khu vực", { exact: true }), "(3) the form").toBeVisible();
    // (4) STUB, after (3): again one read, and one catalog.
    expect(stub.listReads(), "(4) one read per opening").toBe(readsBeforeB + 1);
    expect(stub.catalogReads().slice(catalogBeforeB).map((record) => record.path), "(4) one catalog").toEqual(ONE_CATALOG);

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
    // (3) RAW head: ?page=2, and a filtered address, have the same canonical (listing-search E07-S9 spec 3.1, D17).
    const second = unescapeHtml((await raw(request, "/?page=2")).text);
    expect(canonicalHref(second), "(3) the canonical of ?page=2").toBe(canonicalHref(html));
    const filtered = unescapeHtml((await raw(request, "/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc&page=2")).text);
    expect(canonicalHref(filtered), "(3) the canonical of a filtered address").toBe(canonicalHref(html));
    // (4) RAW head: the site's title.
    expect(html, "(4) the title").toContain(`<title>${SITE_TITLE}</title>`);
    // (5) RAW: no structured data.
    expect(home.text, "(5) no structured data").not.toContain("application/ld+json");

    // (6) DOM: in three states, every link of the block is in the allowed set.
    const block = homeListings(page);
    const filteredPath = "/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc&page=2";
    const states: Array<[string, ListAnswer, Locator, string]> = [
      ["/", ok(SHOWN), cardLinks(block).first(), "/"],
      ["/?page=3", ok([], 25), block.getByText(PAST_END, { exact: true }), "/?page=3"],
      ["/", errorAnswer(500, "INTERNAL_ERROR"), block.getByText(FAILED, { exact: true }), "/"],
      [filteredPath, ok(twentyCards(), 142, { hasNext: true }), block.getByRole("navigation", { name: PAGES }), filteredPath],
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
        expect(allowedHref(href) || href === retryHref, `(6) ${href} of ${path}`).toBe(true);
        if (path === filteredPath && isHomeAddress(href)) {
          expect(href, `(6) ${href} keeps the applied search`).toMatch(/^\/\?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc/);
        }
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
    // so the pager shows; then Tab from the account line reaches the trust link, "Sắp xếp:", the three links of each
    // card (its image, its title, "Xem chi tiết"; listing-search E07-S9 spec 3.8), and after the cards the first page
    // link. The form stands before the account line, so it is not in the walk.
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
    expect(await isFocused(block.getByLabel(ORDER, { exact: true })), "the order box").toBe(true);
    for (const [index, item] of cards.entries()) {
      const links = cardOf(block, item).locator('a[href^="/properties/"]');
      for (const [at, name] of ["image", "title", "details"].entries()) {
        await page.keyboard.press("Tab");
        expect(await isFocused(links.nth(at)), `card ${index + 1}, its ${name} link`).toBe(true);
      }
    }
    await page.keyboard.press("Tab");
    const pager = block.getByRole("navigation", { name: PAGES });
    expect(await isFocused(pager.getByRole("link").first()), "the first page link").toBe(true);
  });

  test("homeSearchBuild_searchInPlace_addressListFocus (S9-AC-28, S9-AC-43; US-10 AC-4, BR-20)", async ({ page }) => {
    // listing-search E07-S9 spec 3.3, 3.4: "Tìm kiếm" with a ward and a range searches in place. While the browser's own
    // request of the new address is held, the block shows only its title, its trust link and the loading sentence, and
    // the form keeps its choices; then the address, the list query of the same search, the count, the section focused
    // and its title in the viewport.
    const block = homeListings(page);
    const area = page.getByLabel("Khu vực", { exact: true });
    const range = page.getByLabel("Khoảng giá", { exact: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    stub.setListAnswers([ok(SHOWN)]);
    expect((await page.goto("/"))?.status(), "status of /").toBe(200);
    await expect(cardLinks(block), "the first list").toHaveCount(3, SETTLE);
    await expect(area, "the form").toBeVisible(SETTLE);

    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === "/" && url.searchParams.get("ward") === "20194",
      async (route) => {
        await released;
        await route.continue();
      },
    );
    await area.selectOption("ward:20194");
    await range.selectOption("range2");
    stub.setListAnswers([ok([X], 1)]);
    const before = stub.listReads();
    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();

    // (1) held: the block's visible text is its title, its link and the loading sentence; the form keeps its choices.
    await expect(block.getByText(LOADING, { exact: true }), "(1) the loading sentence").toBeVisible();
    await expect(block, "(1) only title, link and loading sentence").toHaveText(`${TITLE} ${TRUST_LINK} ${LOADING}`, { useInnerText: true });
    await expect(area, "(1) the area kept").toHaveValue("ward:20194");
    await expect(range, "(1) the range kept").toHaveValue("range2");

    // (2) the answer: the address, the list query of the same search, the count.
    release();
    await expect(page, "(2) the address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999$/, SETTLE);
    await expect(block.getByText("Tìm thấy 1 căn hộ", { exact: true }), "(2) the count").toBeVisible(SETTLE);
    await expect(cardLinks(block), "(2) the new list").toHaveCount(1);
    const reads = stub.listRecords().slice(before).map((record) => Object.fromEntries(new URLSearchParams(record.query)));
    expect(reads, "(2) the list query").toEqual([{ page: "1", province: "48", ward: "20194", rentFrom: "5000000", rentTo: "7999999" }]);
    await expect(area, "(2) the area applied").toHaveValue("ward:20194");
    await expect(range, "(2) the range applied").toHaveValue("range2");

    // (3) the section has the focus, and its title is in the viewport.
    await expect(block, "(3) the focus").toBeFocused();
    await expect(block.getByRole("heading", { level: 2, name: TITLE, exact: true }), "(3) the title in view").toBeInViewport();
  });

  test("homeSearchBuild_pendingChoice_survivesSortAndPage (BR-20; E07S9-D11)", async ({ page }) => {
    // listing-search E07-S9 spec 3.2, 3.3: a choice in the boxes changes nothing until "Tìm kiếm"; a sort and a page
    // button keep it in the boxes; "Tìm kiếm" then searches it, in the order in use.
    const block = homeListings(page);
    const area = page.getByLabel("Khu vực", { exact: true });
    const range = page.getByLabel("Khoảng giá", { exact: true });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    await page.goto("/");
    await expect(cardLinks(block), "the first list").toHaveCount(20, SETTLE);

    await area.selectOption("ward:20242");
    await range.selectOption("range3");
    await expect(page, "the choice alone opens nothing").toHaveURL(/\/$/);

    // (1) a sort: the address of the new order alone; the boxes keep the choice.
    await block.getByLabel(ORDER, { exact: true }).selectOption("rent-desc");
    await expect(page, "(1) the sort's address").toHaveURL(/\/\?sort=rent-desc$/, SETTLE);
    await expect(block.getByText("Trang 1/8", { exact: true }), "(1) its list").toBeVisible(SETTLE);
    await expect(area, "(1) the area kept").toHaveValue("ward:20242");
    await expect(range, "(1) the range kept").toHaveValue("range3");

    // (2) a page button: the applied search at page 2; the boxes keep the choice.
    await block.getByRole("navigation", { name: PAGES }).getByRole("link", { name: "Trang 2", exact: true }).click();
    await expect(page, "(2) the page's address").toHaveURL(/\/\?sort=rent-desc&page=2$/, SETTLE);
    await expect(block.getByText("Trang 2/8", { exact: true }), "(2) its list").toBeVisible(SETTLE);
    await expect(area, "(2) the area kept").toHaveValue("ward:20242");
    await expect(range, "(2) the range kept").toHaveValue("range3");

    // (3) "Tìm kiếm": the choice, the order in use, page 1.
    const before = stub.listReads();
    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await expect(page, "(3) the search's address").toHaveURL(/\/\?ward=20242&rent-from=8000000&rent-to=11999999&sort=rent-desc$/, SETTLE);
    await expect(block.getByText("Trang 1/8", { exact: true }), "(3) its list").toBeVisible(SETTLE);
    expect(listQueries(stub, before), "(3) the list query").toEqual([
      { page: "1", province: "48", ward: "20242", rentFrom: "8000000", rentTo: "11999999", sort: "RENT_DESC" },
    ]);
  });

  test("homeSearchBuild_sort_inPlaceNoScroll (US-11 AC-2; E07S9-D10)", async ({ page }) => {
    // listing-search E07-S9 spec 3.3: "Sắp xếp:" opens page 1 of the same search in the new order, without a scroll, also
    // while its answer is held (the list's place keeps its room); the focus is on the select again when the new list shows.
    const block = homeListings(page);
    const order = block.getByLabel(ORDER, { exact: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    await page.goto("/?ward=20194&rent-from=5000000&rent-to=7999999&page=2");
    await expect(block.getByText("Trang 2/8", { exact: true }), "the first list").toBeVisible(SETTLE);
    // The select near the bottom of the viewport, so a scroll to the list's start, or a page that gets shorter while the
    // step waits, would move the page.
    await order.evaluate((select) => window.scrollBy(0, select.getBoundingClientRect().bottom - window.innerHeight + 40));
    const top = await page.evaluate(() => window.scrollY);

    const release = await hold(page, (url) => url.pathname === "/" && url.searchParams.get("sort") === "rent-asc");
    await order.focus();
    await order.selectOption("rent-asc");
    await expect(block.getByText(LOADING, { exact: true }), "(0) the step waits").toBeVisible();
    expect(await page.evaluate(() => window.scrollY), "(0) the position while it waits").toBe(top);
    release();
    await expect(page, "(1) the address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-asc$/, SETTLE);
    await expect(block.getByText("Trang 1/8", { exact: true }), "(1) page 1").toBeVisible(SETTLE);
    await expect(order, "(1) the new order").toHaveValue("rent-asc");
    // (2) the scroll position is the one before the sort; the focus is on the select.
    expect(await page.evaluate(() => window.scrollY), "(2) the position").toBe(top);
    await expect(order, "(2) the focus").toBeFocused();
  });

  test("homeSearchBuild_pager_inPlaceBackReturns (US-11 AC-12; BR-15; E07S9-D10)", async ({ page }) => {
    // listing-search E07-S9 spec 3.3: a page button opens that page in place: (1) its address without the fragment, in
    // the same document; (2) the list section focused, its title in the viewport; (3) Back shows the search before it.
    const block = homeListings(page);
    const area = page.getByLabel("Khu vực", { exact: true });
    const range = page.getByLabel("Khoảng giá", { exact: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    await page.goto("/?ward=20194&rent-from=5000000&rent-to=7999999");
    await expect(block.getByText("Trang 1/8", { exact: true }), "the first list").toBeVisible(SETTLE);
    await page.evaluate(() => Object.assign(window, { sameDocument: true }));

    await block.getByRole("navigation", { name: PAGES }).getByRole("link", { name: "Trang 2", exact: true }).click();
    // (1) the address of page 2, without the fragment; no new document.
    await expect(page, "(1) the address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999&page=2$/, SETTLE);
    await expect(block.getByText("Trang 2/8", { exact: true }), "(1) page 2").toBeVisible(SETTLE);
    expect(new URL(page.url()).hash, "(1) no fragment").toBe("");
    expect(await page.evaluate(() => "sameDocument" in window), "(1) the same document").toBe(true);
    // (2) the focus on the list section, its title in the viewport.
    await expect(block, "(2) the focus").toBeFocused();
    await expect(block.getByRole("heading", { level: 2, name: TITLE, exact: true }), "(2) the title in view").toBeInViewport();

    // (3) Back: the search before it, its values in the boxes.
    await page.goBack();
    await expect(page, "(3) the address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999$/, SETTLE);
    await expect(block.getByText("Trang 1/8", { exact: true }), "(3) page 1").toBeVisible(SETTLE);
    await expect(area, "(3) the area").toHaveValue("ward:20194");
    await expect(range, "(3) the range").toHaveValue("range2");
  });

  test("homeSearchBuild_addressOpened_sameSearch (BR-20; E-21, E-27)", async ({ page }) => {
    // listing-search E07-S9 spec 3.1: an address opened new, with an unknown ward before a known one, a range, an order
    // and another parameter: the boxes, the results row and the list query are those of its valid part.
    const block = homeListings(page);
    stub.setListAnswers([ok([X], 1)]);
    const before = stub.listReads();
    await page.goto("/?ward=99999&ward=20242&rent-from=12000000&sort=rent-asc&type=x");
    await expect(block.getByText("Tìm thấy 1 căn hộ", { exact: true }), "the row").toBeVisible(SETTLE);
    await expect(page.getByLabel("Khu vực", { exact: true }), "the area").toHaveValue("ward:20242");
    await expect(page.getByLabel("Khoảng giá", { exact: true }), "the range").toHaveValue("range4");
    await expect(block.getByLabel(ORDER, { exact: true }), "the order").toHaveValue("rent-asc");
    await expect(block.getByRole("button", { name: "Xóa bộ lọc" }), "the clear").toHaveCount(1);
    expect(listQueries(stub, before), "the list query").toEqual([
      { page: "1", province: "48", ward: "20242", rentFrom: "12000000", sort: "RENT_ASC" },
    ]);
  });

  test("homeSearchBuild_sortThenSearch_bothApplied (E07S9-D7)", async ({ page }) => {
    // listing-search E07-S9 spec 3.3 "Two quick steps": while a sort waits, "Tìm kiếm" takes the boxes' values and the
    // order that sort sent.
    const block = homeListings(page);
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    await page.goto("/");
    await expect(cardLinks(block), "the first list").toHaveCount(20, SETTLE);

    const release = await hold(page, (url) => url.pathname === "/" && url.searchParams.get("sort") === "rent-desc" && !url.searchParams.has("ward"));
    await block.getByLabel(ORDER, { exact: true }).selectOption("rent-desc");
    await expect(block.getByText(LOADING, { exact: true }), "the sort waits").toBeVisible();
    await page.getByLabel("Khu vực", { exact: true }).selectOption("ward:20194");
    await page.getByLabel("Khoảng giá", { exact: true }).selectOption("range2");
    stub.setListAnswers([ok([X], 1)]);
    const before = stub.listReads();
    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    release();

    await expect(page, "the second step's address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-desc$/, SETTLE);
    await expect(block.getByText("Tìm thấy 1 căn hộ", { exact: true }), "its list").toBeVisible(SETTLE);
    // The held request of the replaced sort goes on after `release`, and nothing orders the two on the server: the second
    // step's query is found by its ward, not by its place.
    expect(listQueries(stub, before).filter((query) => "ward" in query), "the second step's list query, once").toEqual([
      { page: "1", province: "48", ward: "20194", rentFrom: "5000000", rentTo: "7999999", sort: "RENT_DESC" },
    ]);
  });

  test("homeSearchBuild_backWhileSortWaits_orderOfTheAddress (SV-470)", async ({ page }) => {
    // Both entries hold the default order, so Back changes no applied order: it only ends the wait of the sort.
    const block = homeListings(page);
    const order = block.getByLabel(ORDER, { exact: true });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    await page.goto("/");
    await expectHydrated(order);
    await page.getByLabel("Khu vực", { exact: true }).selectOption("ward:20194");
    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await expect(page, "the second entry").toHaveURL(/\/\?ward=20194$/, SETTLE);
    await expect(order, "its order box").toBeVisible(SETTLE);

    const release = await hold(page, (url) => url.pathname === "/" && url.searchParams.get("sort") === "rent-desc");
    await order.selectOption("rent-desc");
    await expect(block.getByText(LOADING, { exact: true }), "the sort waits").toBeVisible();
    await page.goBack();
    await expect(page, "the first entry").toHaveURL(/:\d+\/$/, SETTLE);
    await expect(cardLinks(block).first(), "its list").toBeVisible(SETTLE);
    await expect(order, "the order").toHaveValue("");

    // The late answer of the dropped sort changes nothing. The page aborts it once it has begun, so `finished()` would
    // never return.
    const late = page.waitForResponse((response) => new URL(response.url()).searchParams.get("sort") === "rent-desc", SETTLE);
    release();
    await late;
    await expectHydrated(order);
    expect([new URL(page.url()).search, await order.inputValue()], "after the late answer").toEqual(["", ""]);
  });

  test("homeSearchBuild_choiceBeforeScripts_carriedOut (E07S9-D7)", async ({ page }) => {
    // The boxes and the order are chosen on the server's HTML, while every script of the page is held.
    const block = homeListings(page);
    const order = block.getByLabel(ORDER, { exact: true });
    const range = page.getByLabel("Khoảng giá", { exact: true });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    const release = await hold(page, isPageScript);
    await page.goto("/", { waitUntil: "commit" });
    await expect(cardLinks(block), "the first list").toHaveCount(20, SETTLE);
    const before = stub.listReads();
    await range.selectOption("range2");
    await order.selectOption("rent-desc");
    release();

    // The order is carried out once; the box keeps its choice, which nothing has searched yet.
    await expect(page, "(1) the address").toHaveURL(/\/\?sort=rent-desc$/, SETTLE);
    await expect(order, "(1) the order").toHaveValue("rent-desc", SETTLE);
    await expect(range, "(1) the price box").toHaveValue("range2");
    expect(listQueries(stub, before), "(1) the list queries").toEqual([{ page: "1", sort: "RENT_DESC" }]);

    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await expect(page, "(2) the address").toHaveURL(/\/\?rent-from=5000000&rent-to=7999999&sort=rent-desc$/, SETTLE);
  });

  test("homeSearchBuild_searchBeforeScripts_orderAndRange (E07S9-D7)", async ({ page }) => {
    // The order, the price and "Tìm kiếm", all before any script of the page has run: React carries out the press later.
    const block = homeListings(page);
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    const release = await hold(page, isPageScript);
    await page.goto("/", { waitUntil: "commit" });
    await expect(cardLinks(block), "the first list").toHaveCount(20, SETTLE);
    await block.getByLabel(ORDER, { exact: true }).selectOption("rent-desc");
    await page.getByLabel("Khoảng giá", { exact: true }).selectOption("range2");
    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    release();

    await expect(page, "the address").toHaveURL(/\/\?rent-from=5000000&rent-to=7999999&sort=rent-desc$/, SETTLE);
    await expect(block.getByLabel(ORDER, { exact: true }), "the order").toHaveValue("rent-desc", SETTLE);
    await expect(page.getByLabel("Khoảng giá", { exact: true }), "the price box").toHaveValue("range2");
  });

  test("homeSearchBuild_backAndReload_addressWins (US-11 AC-12)", async ({ page }) => {
    // A browser may restore what a form held on Back or a reload: that is no choice, the address says the search.
    const block = homeListings(page);
    const order = block.getByLabel(ORDER, { exact: true });
    const range = page.getByLabel("Khoảng giá", { exact: true });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    await page.goto("/");
    await expectHydrated(order);
    await range.selectOption("range2");
    await order.selectOption("rent-desc");
    await expect(page, "the sorted list").toHaveURL(/\/\?sort=rent-desc$/, SETTLE);
    await expect(order).toHaveValue("rent-desc", SETTLE);
    await range.selectOption("range3");

    await page.reload();
    await expectHydrated(order);
    await expectHydrated(range);
    expect([new URL(page.url()).search, await order.inputValue(), await range.inputValue()], "after a reload").toEqual(["?sort=rent-desc", "rent-desc", ""]);

    // The first entry, whose order box held another order when it was left.
    await page.goto("/trust-policy");
    const before = stub.listReads();
    await page.evaluate(() => window.history.go(-2));
    await expect(page, "the first entry").toHaveURL(/:\d+\/$/, SETTLE);
    await expectHydrated(order);
    await expectHydrated(range);
    expect([new URL(page.url()).search, await order.inputValue(), await range.inputValue()], "after Back").toEqual(["", "", ""]);
    // One read, in the default order: that order is sent as no `sort`, and the API then takes its own default.
    expect(listQueries(stub, before), "the list queries after Back").toEqual([{ page: "1" }]);
  });

  test("homeSearchBuild_sameSearchAgain_listShows (E07S9-P4)", async ({ page }) => {
    // listing-search E07-S9 spec 3.3: "Tìm kiếm" pressed again with the same values: the list shows, and the button
    // is enabled once its answer is there.
    const block = homeListings(page);
    const button = page.getByRole("button", { name: "Tìm kiếm", exact: true });
    stub.setListAnswers([ok(SHOWN)]);
    await page.goto("/");
    await expect(cardLinks(block), "the first list").toHaveCount(3, SETTLE);
    await page.getByLabel("Khu vực", { exact: true }).selectOption("ward:20194");
    await page.getByLabel("Khoảng giá", { exact: true }).selectOption("range2");

    stub.setListAnswers([ok([X], 1)]);
    await button.click();
    await expect(page, "(1) the address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999$/, SETTLE);
    await expect(cardLinks(block), "(1) the list").toHaveCount(1, SETTLE);

    await button.click();
    await expect(cardLinks(block), "(2) the list again").toHaveCount(1, SETTLE);
    await expect(cardLinks(block).first(), "(2) the card shows").toBeVisible(SETTLE);
    await expect(block.getByText(LOADING, { exact: true }), "(2) no loading sentence").toHaveCount(0, SETTLE);
    await expect(button, "(2) the button enabled").toBeEnabled(SETTLE);
    await expect(page, "(2) the address").toHaveURL(/\/\?ward=20194&rent-from=5000000&rent-to=7999999$/);
  });

  test("homeSearchBuild_formArrives_roomKept (S9-AC-28; spec 6.3)", async ({ browser }) => {
    // listing-search E07-S9 spec 6.3: at each size the room the search section keeps for the form, as a page without
    // JavaScript shows it (the prerendered shell before the form streams in), is as high as the form.
    stub.setListAnswers([ok(SHOWN)]);
    const sizes = [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 800, height: 900 },
      { width: 1280, height: 800 },
    ];
    for (const viewport of sizes) {
      const shell = await browser.newContext({ viewport, javaScriptEnabled: false });
      const shellPage = await shell.newPage();
      await shellPage.goto("/");
      const room = await shellPage.locator("#home-search > [aria-hidden='true']").boundingBox();
      await shell.close();

      const full = await browser.newContext({ viewport });
      const fullPage = await full.newPage();
      await fullPage.goto("/");
      const form = fullPage.getByRole("form", { name: "Tìm căn hộ cho thuê" });
      await expect(form, `the form at ${viewport.width}px`).toBeVisible(SETTLE);
      const shown = await form.boundingBox();
      await full.close();

      expect(room?.height, `the room at ${viewport.width} × ${viewport.height}`).toBeGreaterThan(0);
      expect(Math.round(room?.height ?? 0), `the room and the form at ${viewport.width} × ${viewport.height}`).toBe(
        Math.round(shown?.height ?? -1),
      );
    }
  });
});
