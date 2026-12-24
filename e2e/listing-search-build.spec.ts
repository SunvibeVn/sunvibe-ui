import { type APIRequestContext, type APIResponse, expect, type Locator, type Page, test } from "@playwright/test";

import { expectHydrated, isPageScript } from "./support/hydration";
import { type ListAnswer, type PublicListingStub, startPublicListingStub } from "./support/public-listing-stub";

// listing-search E07-S8 (spec 3, 7.2, 7.4, 7.5; S8-AC-11, S8-AC-16, S8-AC-17 to S8-AC-24, S8-AC-27a, S8-AC-27b, S8-AC-34,
// S8-AC-37, S8-AC-39) and E07-S9 (spec 3.5 to 3.8; S9-AC-15 to S9-AC-24, S9-AC-32, S9-AC-36, S9-AC-54, S9-AC-61): /rentals,
// the search page, its price filter, the card, the home form and the home block on a production build, reading the stub
// (e2e/support/public-listing-stub.ts) on the port of API_BASE_URL: the list with the service key and the visitor IP
// header, the two catalog paths without them. The allowed command of the writer runs this file with
// home-listings-build.spec.ts on one build (E07S8-P2):
//
//   E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 LISTING_READ_SERVICE_KEY=e2e-stub-key LISTING_READ_VISITOR_IP_HEADER=x-real-ip npm run e2e -- --grep @home-listings-build
//
// (`--grep @listing-search-build` selects this file alone.) Tagged @build-only, never @production: the CI job that runs
// --grep @production builds without the switch and must not select it. Without API_BASE_URL or LISTING_READ_SERVICE_KEY
// it fails in beforeAll, naming that command (no skip). One worker in file order: each test sets the stub's answers
// first, and counts reads relative to a count taken before its opening (a failed test restarts the worker and the stub).
// The catalog of every test, unless it sets another: province 48 "Đà Nẵng" with the wards 20194 and 20242 (spec 7.7).
// It signs nobody in and sends no cookie.
//
// Readings: DOM, the rendered page; RAW, a request.get read to its end, for the status, the headers and the absence
// of a text; STUB, the stub's records, read after the opening. A redirect or a failure of the search page is decided
// after its answer has begun: a 200 with noindex, and the browser moves on or shows the error page (ADR-012 D12-14). The
// status of such an answer is read on the browser's own opening; its HTML and its reads on a RAW read with the
// browser's user agent, so nothing the browser asks for next is counted (spec 8.5).

const COMMAND =
  "E2E_SERVER=production NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED=true API_BASE_URL=http://127.0.0.1:18081 LISTING_READ_SERVICE_KEY=e2e-stub-key LISTING_READ_VISITOR_IP_HEADER=x-real-ip npm run e2e -- --grep @home-listings-build";

/** The key of the run's command: it must never reach an answer. */
const STUB_KEY = "e2e-stub-key";
/** The trusted visitor IP header of a RAW read, and a forged X-Forwarded-For the web server must never forward. */
const RAW_HEADERS = { "x-real-ip": "198.51.100.23", "x-forwarded-for": "203.0.113.99" };

const SEARCH = "/rentals/long-term";
const EMPTY_ALL = "Hiện chưa có tin cho thuê nào trên 43space.";
const EMPTY_FILTERED = "Không có tin nào khớp bộ lọc của bạn.";
const SEARCH_CAP = "Chỉ xem được 1.000 tin đầu. Hãy thêm bộ lọc để thu hẹp kết quả.";
const HOME_CAP = "Chỉ xem được 1.000 tin đầu ở đây.";
const FAILURE_MESSAGE = "Trang tạm thời chưa tải được. Vui lòng thử lại sau ít phút.";
/** The home block's failure sentence (listing-search E07-S9 spec 3.4). */
const HOME_FAILED = "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.";
const HOME_FORM = "Tìm căn hộ cho thuê";
const RENT_IGNORED = "Khoảng giá không hợp lệ nên đã được bỏ qua.";
const RENT_ASC = "Giá thấp đến cao";
const RENT_DESC = "Giá cao đến thấp";
const NOT_FOUND_HEADING = "Không tìm thấy tin đăng";
/** The count line: "{n} tin" in Vietnamese digits, or "Hơn 1.000 tin". */
const COUNT_LINE = /^(\d{1,3}(\.\d{3})* tin|Hơn 1\.000 tin)$/;
/** The first assertion of an opening waits for its reads, each up to 10 s (BR-16). */
const SETTLE = { timeout: 15_000 };

const PROVINCES: ListAnswer = { status: 200, body: [{ code: "48", name: "Đà Nẵng" }] };
const WARDS_48: ListAnswer = {
  status: 200,
  body: [
    { code: "20194", name: "Thanh Bình", type: "WARD" },
    { code: "20242", name: "Hải Châu", type: "WARD" },
  ],
};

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
const Y = card("TD-9999-9999", "", "Phòng gần biển Mỹ Khê", 4_200_000);
/** X's rent in the second answer, a rent no other card has. */
const R2 = 9_100_000;

/** Twenty cards of distinct valid codes (TD-D?DD-DDDD). */
function twentyCards(): StubCard[] {
  const letters = "ACEFGHJKLMNPQRSTUVWX";
  return Array.from({ length: 20 }, (_, index) =>
    card(`TD-D${letters[index]}DD-DDDD`, "nha-nguyen-can", `Tin tìm kiếm số ${index + 1}`, 5_000_000 + index * 100_000),
  );
}

function ok(cards: StubCard[], count = cards.length, extra: { countCapped?: boolean; hasNext?: boolean } = {}): ListAnswer {
  return { status: 200, body: { cards, count, countCapped: false, hasNext: false, ...extra } };
}

const errorAnswer = (status: number, code: string): ListAnswer => ({
  status,
  body: { code, message: "Stub failure.", errors: [], correlationId: "stub" },
});

/** The card's rent (listing-search E07-S9 spec 3.8): all digits with commas, then its unit. */
const rentText = (amount: number): string => `${new Intl.NumberFormat("en-US").format(amount)} vnd/tháng`;
const hrefOf = (item: StubCard): string => `/properties/${item.urlWords ? `${item.urlWords}-` : ""}${item.code.toLowerCase()}`;

/** Undoes the HTML escaping React applies to text and attribute values. */
const unescapeHtml = (text: string): string =>
  text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** A RAW read: the trusted visitor IP and a forged X-Forwarded-For, no redirect followed, the answer read to its end. */
async function raw(request: APIRequestContext, path: string): Promise<{ response: APIResponse; text: string }> {
  const response = await request.get(path, { headers: RAW_HEADERS, maxRedirects: 0 });
  return { response, text: await response.text() };
}

/** A RAW read as the browser's first document request: its own user agent, no redirect followed, read to its end. */
async function rawAsBrowser(
  page: Page,
  request: APIRequestContext,
  path: string,
): Promise<{ response: APIResponse; text: string }> {
  const userAgent = await page.evaluate(() => navigator.userAgent);
  const response = await request.get(path, { headers: { ...RAW_HEADERS, "user-agent": userAgent }, maxRedirects: 0 });
  return { response, text: await response.text() };
}

/** The `content` of every robots meta tag of an answer. */
function robotsOf(html: string): string[] {
  return [...html.matchAll(/<meta\b[^>]*\bname="robots"[^>]*>/g)].map(([tag]) => /\bcontent="([^"]*)"/.exec(tag)?.[1] ?? "");
}

/** What the stub was asked after a mark: the catalog reads by kind, and the query of each list read. */
type Reads = { provinces: number; wards: number; list: string[] };

/** The one Location of a 3xx answer (Next may repeat the header with one value). */
function locationOf(response: APIResponse): string {
  const values = new Set(
    response
      .headersArray()
      .filter((header) => header.name.toLowerCase() === "location")
      .map((header) => header.value),
  );
  expect(values.size, "one Location value").toBe(1);
  const url = new URL([...values][0], "http://origin.test");
  return `${url.pathname}${url.search}`;
}

/** The title link of each card: a card has three links to its listing, one of them in its heading (E07-S9 spec 3.8). */
const cardLinks = (scope: Locator): Locator => scope.locator(':is(h2, h3) > a[href^="/properties/"]');

/** The card that holds the title link of `item`. */
const cardOf = (scope: Locator, item: StubCard): Locator =>
  scope.locator("article").filter({ has: scope.page().locator(`:is(h2, h3) > a[href="${hrefOf(item)}"]`) });

/** The text of the selected option of a select. */
function selectedText(select: Locator): Promise<string> {
  return select.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? "");
}

/** Holds the browser's own requests whose address `matches` until the returned function is called (E07-S9 spec 7.8). */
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

/** The path and query of the canonical link of the page on the screen. */
async function canonicalPath(page: Page): Promise<string> {
  const href = await page.locator('link[rel="canonical"]').getAttribute("href");
  const url = new URL(href ?? "about:blank", "http://origin.test");
  return `${url.pathname}${url.search}`;
}

test.use({ trace: "off" });

test.describe("the search page on a production build with a stub API (listing-search E07-S8) @build-only @listing-search-build @home-listings-build", () => {
  let stub: PublicListingStub;
  let apiBaseUrl: string;

  test.beforeAll(async () => {
    const base = process.env.API_BASE_URL;
    if (!base || !process.env.LISTING_READ_SERVICE_KEY) {
      throw new Error(`API_BASE_URL or LISTING_READ_SERVICE_KEY is not set. Run these tests with: ${COMMAND}`);
    }
    apiBaseUrl = base;
    stub = await startPublicListingStub(Number(new URL(base).port));
  });

  test.afterAll(async () => {
    await stub?.close();
  });

  test.beforeEach(() => {
    stub.setProvincesAnswer(PROVINCES);
    stub.setWardsAnswer("48", WARDS_48);
  });

  const markReads = () => ({ list: stub.listReads(), catalog: stub.catalogReads().length });

  function readsAfter(before: { list: number; catalog: number }): Reads {
    const catalog = stub.catalogReads().slice(before.catalog);
    return {
      provinces: catalog.filter((record) => record.path === "/api/v1/public/provinces").length,
      wards: catalog.filter((record) => record.path.endsWith("/wards")).length,
      list: stub.listRecords().slice(before.list).map((record) => record.query),
    };
  }

  /** The browser's opening of an address that is no page of the search: a 200, then page 1 of the same search. */
  async function expectOpensFirstPage(page: Page, address: string): Promise<void> {
    const response = await page.goto(address, { waitUntil: "commit" });
    expect(response?.status(), `(2) DOM, the first answer of ${address}`).toBe(200);
    await expect(page, `(2) DOM, the address after ${address}`).toHaveURL(/\/rentals\/long-term\?province=48&sort=rent-asc$/, SETTLE);
    await expect(cardLinks(page.getByRole("main")), `(2) DOM, the cards after ${address}`).toHaveCount(2, SETTLE);
    expect(await selectedText(page.getByLabel("Xếp theo", { exact: true })), `(2) DOM, the order after ${address}`).toBe(RENT_ASC);
  }

  test("listingSearchBuild_rentals_raw307WithoutQuery (S8-AC-11)", async ({ request }) => {
    for (const path of ["/rentals", "/rentals?province=48&ward=20242&x=1"]) {
      const before = markReads();
      const { response } = await raw(request, path);

      // (1) RAW: a temporary redirect to the search page, decided during the prerender: the query is dropped.
      expect(response.status(), `(1) status of ${path}`).toBe(307);
      expect(locationOf(response), `(1) the address of ${path}`).toBe(SEARCH);
      // (2) STUB: nothing is read.
      expect.soft(readsAfter(before), `(2) the reads of ${path}`).toEqual({ provinces: 0, wards: 0, list: [] });
    }
  });

  test("listingSearchBuild_page50Capped_sentenceNoNext (S8-AC-17)", async ({ page }) => {
    stub.setListAnswers([ok(twentyCards(), 1000, { countCapped: true })]);
    const response = await page.goto(`${SEARCH}?page=50`);
    const main = page.getByRole("main");

    // (1) the status and the capped count line.
    expect(response?.status(), "(1) status").toBe(200);
    await expect(main.getByText("Hơn 1.000 tin", { exact: true }), "(1) the count line").toBeVisible(SETTLE);
    // (2) 20 cards, the pager and the cap sentence, the whole text of its element.
    await expect(cardLinks(main), "(2) 20 cards").toHaveCount(20);
    await expect(main.getByRole("navigation", { name: "Các trang kết quả tìm kiếm" }), "(2) the pager").toBeVisible();
    await expect(main.getByText(SEARCH_CAP, { exact: true }), "(2) the cap sentence").toBeVisible();
    // (3) no "Trang sau".
    await expect(main.getByText("Trang sau", { exact: true }), "(3) no next end").toHaveCount(0);
    expect(stub.listRecords().at(-1)?.query, "(4) the page read").toBe("page=50");
  });

  test("listingSearchBuild_empty_bothSentences (S8-AC-18)", async ({ page }) => {
    const main = page.getByRole("main");
    const order = page.getByLabel("Xếp theo", { exact: true });

    // (1) no listing at all: the sentence of the whole site, "0 tin" and the order in use selected.
    stub.setListAnswers([ok([], 0)]);
    expect((await page.goto(`${SEARCH}?sort=rent-desc`))?.status(), "(1) status").toBe(200);
    await expect(main.getByText(EMPTY_ALL, { exact: true }), "(1) the sentence").toBeVisible(SETTLE);
    await expect(main.getByText("0 tin", { exact: true }), "(1) the count line").toBeVisible();
    expect(await selectedText(order), "(1) the order in use").toBe(RENT_DESC);
    await expect(main.getByText(EMPTY_FILTERED, { exact: true }), "(1) not the filtered sentence").toHaveCount(0);
    await expect(cardLinks(main), "(1) no card").toHaveCount(0);

    // (2) filtered: the filtered sentence, "0 tin", the order in use, the chips and "Xóa mọi bộ lọc".
    stub.setListAnswers([ok([], 0)]);
    expect((await page.goto(`${SEARCH}?province=48&ward=20242&sort=rent-asc`))?.status(), "(2) status").toBe(200);
    await expect(main.getByText(EMPTY_FILTERED, { exact: true }), "(2) the sentence").toBeVisible(SETTLE);
    await expect(main.getByText("0 tin", { exact: true }), "(2) the count line").toBeVisible();
    expect(await selectedText(order), "(2) the order in use").toBe(RENT_ASC);
    await expect(main.getByText(EMPTY_ALL, { exact: true }), "(2) not the site's sentence").toHaveCount(0);
    await expect(page.getByRole("list", { name: "Bộ lọc đang áp" }), "(2) the chips").toBeVisible();
    await expect(main.getByRole("link", { name: "Xóa mọi bộ lọc", exact: true }), "(2) clear all").toBeVisible();
    await expect(cardLinks(main), "(2) no card").toHaveCount(0);
  });

  test("listingSearchBuild_malformedPage_200NoindexThenFirstPage (S8-AC-19)", async ({ page, request }) => {
    for (const value of ["abc", "0", "51"]) {
      const address = `${SEARCH}?province=48&sort=rent-asc&page=${value}`;

      // (1) RAW: a 200 with noindex; STUB: one load, which stops before the list.
      stub.setListAnswers([ok([X, Y])]);
      const before = markReads();
      const first = await rawAsBrowser(page, request, address);
      expect(first.response.status(), `(1) RAW, status of page=${value}`).toBe(200);
      expect(robotsOf(first.text).join(" | "), `(1) RAW, noindex of page=${value}`).toContain("noindex");
      expect.soft(readsAfter(before), `(1) STUB, the reads of page=${value}`).toEqual({ provinces: 1, wards: 1, list: [] });

      // (2) DOM: the browser goes on to page 1 of the same search.
      stub.setListAnswers([ok([X, Y])]);
      await expectOpensFirstPage(page, address);
    }
  });

  test("listingSearchBuild_pastEnd_200NoindexThenFirstPage (S8-AC-19)", async ({ page, request }) => {
    const address = `${SEARCH}?province=48&sort=rent-asc&page=3`;

    // (1) RAW: a 200 with noindex; STUB: one load, whose one list read of page 3 found no card.
    stub.setListAnswers([ok([], 25), ok([X, Y])]);
    const before = markReads();
    const first = await rawAsBrowser(page, request, address);
    expect(first.response.status(), "(1) RAW, status").toBe(200);
    expect(robotsOf(first.text).join(" | "), "(1) RAW, noindex").toContain("noindex");
    expect.soft(readsAfter(before), "(1) STUB, the reads").toEqual({
      provinces: 1,
      wards: 1,
      list: ["page=3&province=48&sort=RENT_ASC"],
    });

    // (2) DOM: the browser goes on to page 1 of the same search.
    stub.setListAnswers([ok([], 25), ok([X, Y])]);
    await expectOpensFirstPage(page, address);
  });

  test("listingSearchBuild_readFails_200NoindexRetryLater (S8-AC-20)", async ({ page, request }) => {
    const main = page.getByRole("main");
    const address = `${SEARCH}?province=48`;
    const listFailed: Reads = { provinces: 1, wards: 1, list: ["page=1&province=48"] };
    const failures: Array<[string, () => void, Reads]> = [
      ["list 500", () => stub.setListAnswers([errorAnswer(500, "INTERNAL_ERROR")]), listFailed],
      ["list 429", () => stub.setListAnswers([errorAnswer(429, "RATE_LIMITED")]), listFailed],
      ["list dropped", () => stub.setListAnswers(["drop"]), listFailed],
      [
        "list 307",
        () =>
          stub.setListAnswers([
            { status: 307, body: {}, location: `${apiBaseUrl}/api/v1/public/listings?page=2` },
            ok([X, Y]),
          ]),
        listFailed,
      ],
      [
        "province list",
        () => {
          stub.setListAnswers([ok([X, Y])]);
          stub.setProvincesAnswer(errorAnswer(500, "INTERNAL_ERROR"));
        },
        { provinces: 1, wards: 0, list: [] },
      ],
      [
        "ward list",
        () => {
          stub.setListAnswers([ok([X, Y])]);
          stub.setWardsAnswer("48", errorAnswer(500, "INTERNAL_ERROR"));
        },
        { provinces: 1, wards: 1, list: [] },
      ],
    ];
    for (const [name, arrange, reads] of failures) {
      stub.setProvincesAnswer(PROVINCES);
      stub.setWardsAnswer("48", WARDS_48);
      arrange();
      const response = await page.goto(address);

      // (1) DOM: a 200 with noindex and the "thử lại sau" texts.
      expect(response?.status(), `(1) status, ${name}`).toBe(200);
      await expect(main.getByText(FAILURE_MESSAGE, { exact: true }), `(1) the message, ${name}`).toBeVisible(SETTLE);
      await expect(main.getByRole("button", { name: "Thử lại" }), `(1) retry, ${name}`).toBeVisible();
      await expect(page.locator('meta[name="robots"]').first(), `(1) noindex, ${name}`).toHaveAttribute("content", /noindex/);
      // (2) DOM: never "no listing" or "no page": no empty sentence, no card, no count line, no not-found answer.
      await expect(main.getByText(EMPTY_FILTERED, { exact: true }), `(2) no empty sentence, ${name}`).toHaveCount(0);
      await expect(main.getByText(EMPTY_ALL, { exact: true }), `(2) no empty sentence, ${name}`).toHaveCount(0);
      await expect(cardLinks(main), `(2) no card, ${name}`).toHaveCount(0);
      await expect(main.getByText(COUNT_LINE), `(2) no count line, ${name}`).toHaveCount(0);
      await expect(main.getByRole("heading", { name: NOT_FOUND_HEADING }), `(2) no not-found answer, ${name}`).toHaveCount(0);

      // (3) RAW, after the same failure was arranged again: a 200 with noindex; STUB: one load, a 307 of the API not
      // followed.
      arrange();
      const before = markReads();
      const first = await rawAsBrowser(page, request, address);
      expect(first.response.status(), `(3) RAW, status, ${name}`).toBe(200);
      expect(robotsOf(first.text).join(" | "), `(3) RAW, noindex, ${name}`).toContain("noindex");
      expect.soft(readsAfter(before), `(3) STUB, the reads, ${name}`).toEqual(reads);
    }
  });

  test("listingSearchBuild_failedSearch_backShowsPreviousSearch (S8-AC-16)", async ({ page }) => {
    const main = page.getByRole("main");
    const order = page.getByLabel("Xếp theo", { exact: true });
    const failure = main.getByText(FAILURE_MESSAGE, { exact: true });
    const previous = /\/rentals\/long-term\?province=48&sort=rent-asc$/;
    stub.setListAnswers([ok([X, Y])]);
    await page.goto(`${SEARCH}?province=48&sort=rent-asc`);
    await expect(cardLinks(main), "the page").toHaveCount(2, SETTLE);

    // (1) another order, searched inside the open page, whose list read fails: the error page at the new address.
    stub.setListAnswers([errorAnswer(500, "INTERNAL_ERROR")]);
    await order.selectOption({ label: RENT_DESC });
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&sort=rent-desc$/, SETTLE);
    await expect(failure, "(1) the message").toBeVisible(SETTLE);
    await expect(cardLinks(main), "(1) no card").toHaveCount(0);

    // (2) Back: the previous search again, its cards and its order, and no failure.
    stub.setListAnswers([ok([X, Y])]);
    await page.goBack();
    await expect(page, "(2) the address").toHaveURL(previous, SETTLE);
    await expect(cardLinks(main), "(2) the cards").toHaveCount(2, SETTLE);
    expect(await selectedText(order), "(2) the order").toBe(RENT_ASC);
    await expect(failure, "(2) no failure message").toHaveCount(0);

    // (3) Forward and Back once more: the failed search is a step like any other, and Back leaves it again.
    stub.setListAnswers([errorAnswer(500, "INTERNAL_ERROR")]);
    await page.goForward();
    await expect(failure, "(3) the failed search again").toBeVisible(SETTLE);
    stub.setListAnswers([ok([X, Y])]);
    await page.goBack();
    await expect(page, "(3) the address").toHaveURL(previous, SETTLE);
    await expect(cardLinks(main), "(3) the cards").toHaveCount(2, SETTLE);
    await expect(failure, "(3) no failure message").toHaveCount(0);
  });

  test("listingSearchBuild_keyboardSearch_focusKept (S8-AC-27a)", async ({ page }) => {
    const main = page.getByRole("main");
    const province = page.getByLabel("Tỉnh/thành", { exact: true });
    const ward = page.getByRole("checkbox", { name: "Phường Hải Châu", exact: true });
    const apply = page.getByRole("button", { name: "Áp dụng", exact: true });
    const order = page.getByLabel("Xếp theo", { exact: true });
    stub.setListAnswers([ok([X, Y])]);
    await page.goto(SEARCH);
    await expect(cardLinks(main), "the page").toHaveCount(2, SETTLE);

    // (1) the province, by the arrow key: its search opens and the select keeps the focus.
    await province.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48$/, SETTLE);
    await expect(main.getByRole("heading", { level: 1, name: "Tin cho thuê tại Đà Nẵng", exact: true }), "(1) the title").toBeVisible(SETTLE);
    await expect(province, "(1) the focus").toBeFocused();
    await expect(province, "(1) the province").toHaveValue("48");

    // (2) a ward and "Áp dụng". The request of the new address waits until the button was seen disabled, so the browser
    // took the focus from it for certain; after the search the button holds the focus again.
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === SEARCH && url.searchParams.get("ward") === "20242",
      async (route) => {
        await released;
        await route.continue();
      },
    );
    await ward.focus();
    await page.keyboard.press("Space");
    await expect(ward, "(2) the ward checked").toBeChecked();
    await apply.focus();
    await page.keyboard.press("Enter");
    await expect(apply, "(2) disabled while the search opens").toBeDisabled();
    release();
    await expect(page, "(2) the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242$/, SETTLE);
    await expect(apply, "(2) the focus").toBeFocused();
    await expect(ward, "(2) the ward").toBeChecked();

    // (3) the order, by the arrow key.
    await order.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page, "(3) the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242&sort=rent-asc$/, SETTLE);
    await expect(order, "(3) the focus").toBeFocused();
    expect(await selectedText(order), "(3) the order").toBe(RENT_ASC);
  });

  test("listingSearchBuild_arrowKeysOnOrder_oneSearchPerStep (S8-AC-27b)", async ({ page }) => {
    const main = page.getByRole("main");
    const order = page.getByLabel("Xếp theo", { exact: true });
    const linkOf = (item: StubCard) => main.locator(`:is(h2, h3) > a[href="${hrefOf(item)}"]`);
    stub.setListAnswers([ok([X])]);
    await page.goto(SEARCH);
    await expect(linkOf(X), "the page").toBeVisible(SETTLE);
    await order.focus();

    // Each step gets another answer, so the new page is known by its card. The second follows with no click between.
    const steps: Array<[string, StubCard, RegExp, string, string]> = [
      ["(1)", Y, /\/rentals\/long-term\?sort=rent-asc$/, RENT_ASC, "page=1&sort=RENT_ASC"],
      ["(2)", X, /\/rentals\/long-term\?sort=rent-desc$/, RENT_DESC, "page=1&sort=RENT_DESC"],
    ];
    for (const [step, item, address, name, query] of steps) {
      stub.setListAnswers([ok([item])]);
      const before = markReads();
      await page.keyboard.press("ArrowDown");
      await expect(page, `${step} the address`).toHaveURL(address, SETTLE);
      await expect(linkOf(item), `${step} the new page's card`).toBeVisible(SETTLE);
      expect(await selectedText(order), `${step} the order`).toBe(name);
      await expect(order, `${step} the focus`).toBeFocused();
      expect.soft(readsAfter(before).list, `${step} one more list read`).toEqual([query]);
    }

    // (3) Back returns to the previous order.
    await page.goBack();
    await expect(page, "(3) the address").toHaveURL(/\/rentals\/long-term\?sort=rent-asc$/, SETTLE);
    await expect.poll(() => selectedText(order), { message: "(3) the order", ...SETTLE }).toBe(RENT_ASC);
  });

  test("listingSearchBuild_querySentKeyAndIp_oneRead (S8-AC-21)", async ({ request }) => {
    const openings: Array<[string, string]> = [
      [`${SEARCH}?ward=20242&page=2&x=1&province=48&ward=20194&ward=20242`, "page=2&province=48&ward=20194&ward=20242"],
      [`${SEARCH}?sort=rent-desc&province=48`, "page=1&province=48&sort=RENT_DESC"],
    ];
    for (const [path, query] of openings) {
      stub.setListAnswers([ok(twentyCards(), 57, { hasNext: true })]);
      const listBefore = stub.listReads();
      const catalogBefore = stub.catalogReads().length;
      const answer = await raw(request, path);
      expect(answer.response.status(), `status of ${path}`).toBe(200);

      // (1) STUB: one list read per opening, holding exactly the applied values.
      const reads = stub.listRecords().slice(listBefore);
      expect(reads.map((record) => record.query), `(1) the query of ${path}`).toEqual([query]);
      // (2) STUB: the key and the trusted visitor IP came, never an X-Forwarded-For.
      expect(reads[0]?.keyPresent, "(2) the key").toBe(true);
      expect(reads[0]?.visitorIp, "(2) the visitor IP").toBe("198.51.100.23");
      expect(reads[0]?.forwardedForCame, "(2) no X-Forwarded-For").toBe(false);
      // (3) STUB: the catalog reads went without the key and without the visitor IP.
      const catalog = stub.catalogReads().slice(catalogBefore);
      expect(new Set(catalog.map((record) => record.path)), "(3) the catalog reads").toEqual(
        new Set(["/api/v1/public/provinces", "/api/v1/public/provinces/48/wards"]),
      );
      for (const record of catalog) {
        expect([record.keyPresent, record.visitorIpCame], `(3) ${record.path}`).toEqual([false, false]);
      }
      // (4) RAW: the key is nowhere in the answer.
      expect(answer.text, "(4) the key in the answer").not.toContain(STUB_KEY);
      expect(unescapeHtml(answer.text), "(4) the key in the HTML").not.toContain(STUB_KEY);
    }
  });

  test("listingSearchBuild_nextOpening_readsAgain (S8-AC-24)", async ({ page }) => {
    const main = page.getByRole("main");

    stub.setListAnswers([ok([X, Y])]);
    const beforeA = stub.listReads();
    await page.goto(SEARCH);
    // (1) DOM: X at its first rent, in its card (listing-search E07-S9 spec 3.8); STUB: one read.
    await expect(cardOf(main, X).getByText(rentText(X.monthlyRent.amount), { exact: true }), "(1) X").toBeVisible(SETTLE);
    expect(stub.listReads(), "(1) one read").toBe(beforeA + 1);

    stub.setListAnswers([ok([{ ...X, monthlyRent: { ...X.monthlyRent, amount: R2 } }])]);
    const beforeB = stub.listReads();
    await page.goto(SEARCH);
    // (2) DOM: the changed answer shows on the next opening; STUB: one more read.
    await expect(cardOf(main, X).getByText(rentText(R2), { exact: true }), "(2) the new rent").toBeVisible(SETTLE);
    await expect(main.locator(`a[href="${hrefOf(Y)}"]`), "(2) Y gone").toHaveCount(0);
    expect(stub.listReads(), "(2) one more read").toBe(beforeB + 1);
  });

  // Replaces listingSearchBuild_homeCatalogFails_noForm200 (listing-search E07-S9 spec 3.5; S9-AC-32; US-11 AC-5).
  test("listingSearchBuild_homeCatalogFails_noFormBlockFailed200 (S8-AC-34, S9-AC-32)", async ({ page, request }) => {
    const form = page.getByRole("form", { name: HOME_FORM });
    const block = page.locator("#home-listings");

    // (1) the control: with the catalog answering, the form shows with its two boxes.
    stub.setListAnswers([ok([X, Y])]);
    expect((await page.goto("/"))?.status(), "(1) status").toBe(200);
    await expect(form, "(1) the form").toBeVisible(SETTLE);
    await expect(form.getByLabel("Khu vực", { exact: true }), "(1) the area box").toBeVisible();
    await expect(form.getByLabel("Khoảng giá", { exact: true }), "(1) the range box").toBeVisible();

    // (2) an unreadable or empty catalog: the home page answers 200 without a form or a message of the form, and the
    // block is Failed in place of its two cards.
    const failures: Array<[string, () => void]> = [
      ["province list 500", () => stub.setProvincesAnswer(errorAnswer(500, "INTERNAL_ERROR"))],
      ["province list dropped", () => stub.setProvincesAnswer("drop")],
      ["province list empty", () => stub.setProvincesAnswer({ status: 200, body: [] })],
      ["ward list 500", () => stub.setWardsAnswer("48", errorAnswer(500, "INTERNAL_ERROR"))],
      ["ward list empty", () => stub.setWardsAnswer("48", { status: 200, body: [] })],
    ];
    for (const [name, arrange] of failures) {
      stub.setProvincesAnswer(PROVINCES);
      stub.setWardsAnswer("48", WARDS_48);
      arrange();
      stub.setListAnswers([ok([X, Y])]);
      expect((await page.goto("/"))?.status(), `(2) status, ${name}`).toBe(200);
      await expect(block.getByText(HOME_FAILED, { exact: true }), `(2) the block failed, ${name}`).toBeVisible(SETTLE);
      await expect(cardLinks(block), `(2) no card, ${name}`).toHaveCount(0);
      await expect(page.locator("#home-search"), `(2) the section, ${name}`).toHaveCount(1);
      await expect(page.locator("#home-search form"), `(2) no form, ${name}`).toHaveCount(0);
      await expect(page.getByLabel("Khu vực", { exact: true }), `(2) no area box, ${name}`).toHaveCount(0);
      await expect(page.getByLabel("Khoảng giá", { exact: true }), `(2) no range box, ${name}`).toHaveCount(0);
      await expect(page.getByText("Lựa chọn khu vực", { exact: true }), `(2) no field, ${name}`).toHaveCount(0);
    }

    // (3) RAW: the page does not wait for the catalog: its shell is prerendered.
    stub.setProvincesAnswer(errorAnswer(500, "INTERNAL_ERROR"));
    const home = await raw(request, "/");
    expect(home.response.status(), "(3) status").toBe(200);
    expect(home.response.headers()["x-nextjs-prerender"], "(3) x-nextjs-prerender").toBe("1");
  });

  // Replaces listingSearchBuild_homeSeeAll_underCardsAndCapNote (listing-search E07-S9 spec 3.4; S9-AC-54).
  test("listingSearchBuild_home_noLinkToSearchPage (S9-AC-54; US-11 AC-8, BR-18)", async ({ page }) => {
    // No link, form or text of the home page leads to the search page, in each state of the block; the trust link stays.
    const block = page.locator("#home-listings");
    const states: Array<[string, ListAnswer, Locator]> = [
      ["/", ok(twentyCards(), 142, { hasNext: true }), block.getByRole("navigation", { name: "Phân trang căn hộ" })],
      ["/?page=50", ok(twentyCards(), 1000, { countCapped: true }), block.getByText(HOME_CAP, { exact: true })],
      ["/?ward=20194", ok([], 0), block.getByText("Chưa có căn hộ phù hợp. Hãy thử khu vực hoặc mức giá khác.", { exact: true })],
      ["/?page=3", ok([], 25), block.getByText("Trang này không còn tin.", { exact: true })],
      ["/", errorAnswer(500, "INTERNAL_ERROR"), block.getByText(HOME_FAILED, { exact: true })],
    ];
    for (const [path, answer, shown] of states) {
      stub.setListAnswers([answer]);
      await page.goto(path);
      await expect(shown, `the state of ${path}`).toBeVisible(SETTLE);
      await expect(page.locator('a[href^="/rentals"]'), `no link to the search page, ${path}`).toHaveCount(0);
      await expect(page.locator('form[action^="/rentals"], [formaction^="/rentals"]'), `no form to it, ${path}`).toHaveCount(0);
      await expect(page.getByText(/Xem tất cả/), `no "see all", ${path}`).toHaveCount(0);
      await expect(block.getByRole("link", { name: "43space kiểm tra những gì?", exact: true }), `the trust link, ${path}`).toHaveAttribute(
        "href",
        "/trust-policy",
      );
    }
  });

  test("listingSearchBuild_homeAndSearchPageN_sameQuery (S8-AC-39, S9-AC-36)", async ({ request }) => {
    for (const n of [1, 3]) {
      stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
      const beforeHome = stub.listReads();
      await raw(request, n === 1 ? "/" : `/?page=${n}`);
      const home = stub.listRecords().slice(beforeHome).map((record) => record.query);

      const beforeSearch = stub.listReads();
      await raw(request, n === 1 ? SEARCH : `${SEARCH}?page=${n}`);
      const search = stub.listRecords().slice(beforeSearch).map((record) => record.query);

      // STUB: page n of the block and of the unfiltered search page send the identical query.
      expect(home, `the home read of page ${n}`).toEqual([`page=${n}`]);
      expect(search, `the search read of page ${n}`).toEqual(home);
    }

    // STUB: a ward, a range and an order at page 2, on the home page and on the search page: one and the same query
    // (listing-search E07-S9 spec 3.5).
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);
    const beforeHome = stub.listReads();
    await raw(request, "/?ward=20242&rent-from=5000000&rent-to=7999999&sort=rent-desc&page=2");
    const home = stub.listRecords().slice(beforeHome).map((record) => record.query);
    const beforeSearch = stub.listReads();
    await raw(request, `${SEARCH}?province=48&ward=20242&rent-from=5000000&rent-to=7999999&sort=rent-desc&page=2`);
    const search = stub.listRecords().slice(beforeSearch).map((record) => record.query);
    expect(home, "the filtered home read").toEqual(["page=2&province=48&ward=20242&rentFrom=5000000&rentTo=7999999&sort=RENT_DESC"]);
    expect(search, "the filtered search read").toEqual(home);
  });

  test("listingSearchBuild_rentFilter_addressChipTitleQuery (S9-AC-15, S9-AC-19, S9-AC-20, S9-AC-22)", async ({ page }) => {
    // listing-search E07-S9 spec 3.6, 3.7: two typed amounts beside an applied province and "Áp dụng": the address in
    // the canonical order, the rent chip, "Tin cho thuê" as the title (a rent is applied), the list query of exactly
    // the applied values, the amounts written "5.000.000"; Back returns to the province's search.
    const main = page.getByRole("main");
    const title = main.getByRole("heading", { level: 1 });
    const from = page.getByLabel("Từ", { exact: true });
    const to = page.getByLabel("Đến", { exact: true });
    const chips = page.getByRole("list", { name: "Bộ lọc đang áp" });
    const rentChip = chips.getByRole("link", { name: "Bỏ bộ lọc Giá từ 5.000.000 ₫ đến 8.000.000 ₫", exact: true });
    stub.setListAnswers([ok([X, Y])]);
    await page.goto(`${SEARCH}?province=48`);
    await expect(title, "the province's title").toHaveText("Tin cho thuê tại Đà Nẵng", SETTLE);
    await expect(cardLinks(main), "the page").toHaveCount(2, SETTLE);

    await from.fill("5.000.000");
    await to.fill("8 000 000");
    stub.setListAnswers([ok([X])]);
    const before = markReads();
    await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
    // (1) the address and the list query.
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&rent-from=5000000&rent-to=8000000$/, SETTLE);
    await expect(cardLinks(main), "(1) the new list").toHaveCount(1, SETTLE);
    expect(readsAfter(before).list, "(1) the list query").toEqual(["page=1&province=48&rentFrom=5000000&rentTo=8000000"]);
    // (2) the chip, the title and the tab title, the amounts as applied.
    await expect(rentChip, "(2) the rent chip").toBeVisible();
    await expect(chips.getByRole("link", { name: "Bỏ bộ lọc Đà Nẵng", exact: true }), "(2) the province chip").toBeVisible();
    await expect(title, "(2) the title").toHaveText("Tin cho thuê");
    await expect(page, "(2) the tab title").toHaveTitle("Tin cho thuê | 43space");
    await expect(from, "(2) from").toHaveValue("5.000.000");
    await expect(to, "(2) to").toHaveValue("8.000.000");

    // (3) Back: the province's search, without the rents.
    await page.goBack();
    await expect(page, "(3) the address").toHaveURL(/\/rentals\/long-term\?province=48$/, SETTLE);
    await expect(title, "(3) the title").toHaveText("Tin cho thuê tại Đà Nẵng", SETTLE);
    await expect(rentChip, "(3) no rent chip").toHaveCount(0);
    await expect(from, "(3) from").toHaveValue("");
    await expect(to, "(3) to").toHaveValue("");
  });

  test("listingSearchBuild_rentFromAboveTo_sentenceNoRents (S9-AC-17; US-3 AC-6, E-2)", async ({ page }) => {
    // listing-search E07-S9 spec 3.6, 3.7 point 3: "from" above "to": both are dropped, the sentence stands above the
    // results, the province stays, the canonical address holds neither; a malformed page leads to page 1 with the
    // pair, which says the sentence too.
    const main = page.getByRole("main");
    const chips = page.getByRole("list", { name: "Bộ lọc đang áp" });
    const inverted = `${SEARCH}?province=48&rent-from=9000000&rent-to=5000000`;

    stub.setListAnswers([ok([X, Y])]);
    const before = markReads();
    expect((await page.goto(inverted))?.status(), "(1) status").toBe(200);
    await expect(main.getByText(RENT_IGNORED, { exact: true }), "(1) the sentence").toBeVisible(SETTLE);
    await expect(cardLinks(main), "(1) the cards").toHaveCount(2);
    expect(readsAfter(before).list, "(1) the list query, no rent").toEqual(["page=1&province=48"]);
    await expect(chips.getByRole("link", { name: "Bỏ bộ lọc Đà Nẵng", exact: true }), "(1) the province stays").toBeVisible();
    await expect(chips.getByRole("link", { name: /Giá/ }), "(1) no rent chip").toHaveCount(0);
    await expect(page.getByLabel("Từ", { exact: true }), "(1) from").toHaveValue("");
    await expect(page.getByLabel("Đến", { exact: true }), "(1) to").toHaveValue("");
    expect(await canonicalPath(page), "(1) the canonical address").toBe("/rentals/long-term?province=48");

    // (2) page=99: the browser goes on to page 1 with the pair, which drops it and says the sentence.
    stub.setListAnswers([ok([X, Y])]);
    const response = await page.goto(`${inverted}&page=99`, { waitUntil: "commit" });
    expect(response?.status(), "(2) the first answer").toBe(200);
    await expect(page, "(2) the address").toHaveURL(/\/rentals\/long-term\?province=48&rent-from=9000000&rent-to=5000000$/, SETTLE);
    await expect(main.getByText(RENT_IGNORED, { exact: true }), "(2) the sentence").toBeVisible(SETTLE);
    await expect(cardLinks(main), "(2) the cards").toHaveCount(2, SETTLE);
    expect(await canonicalPath(page), "(2) the canonical address").toBe("/rentals/long-term?province=48");
  });

  test("listingSearchBuild_twoQuickChoices_bothApplied (S9-AC-23; SV-391 item 6)", async ({ page }) => {
    // listing-search E07-S9 spec 3.7 "Two quick choices": a sort sent before the filter's answer keeps the new filter,
    // and a filter sent before the sort's answer keeps the new order.
    const main = page.getByRole("main");
    const order = page.getByLabel("Xếp theo", { exact: true });
    const apply = page.getByRole("button", { name: "Áp dụng", exact: true });
    stub.setListAnswers([ok([X, Y])]);
    await page.goto(`${SEARCH}?province=48`);
    await expect(cardLinks(main), "the page").toHaveCount(2, SETTLE);

    // (1) a ward and "Áp dụng", its request held; then a sort.
    const releaseFilter = await hold(
      page,
      (url) => url.pathname === SEARCH && url.searchParams.get("ward") === "20242" && !url.searchParams.has("sort"),
    );
    await page.getByRole("checkbox", { name: "Phường Hải Châu", exact: true }).check();
    await apply.click();
    await expect(apply, "(1) the filter waits").toBeDisabled();
    stub.setListAnswers([ok([X])]);
    const first = markReads();
    await order.selectOption({ label: RENT_ASC });
    releaseFilter();
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242&sort=rent-asc$/, SETTLE);
    await expect(cardLinks(main), "(1) its list").toHaveCount(1, SETTLE);
    expect(readsAfter(first).list, "(1) its list query").toContain("page=1&province=48&ward=20242&sort=RENT_ASC");

    // (2) a sort, its request held; then a second ward and "Áp dụng".
    const releaseSort = await hold(
      page,
      (url) => url.pathname === SEARCH && url.searchParams.get("sort") === "rent-desc" && url.searchParams.getAll("ward").length === 1,
    );
    await order.selectOption({ label: RENT_DESC });
    await page.getByRole("checkbox", { name: "Phường Thanh Bình", exact: true }).check();
    stub.setListAnswers([ok([Y])]);
    const second = markReads();
    await apply.click();
    releaseSort();
    await expect(page, "(2) the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20194&ward=20242&sort=rent-desc$/, SETTLE);
    await expect(main.locator(`:is(h2, h3) > a[href="${hrefOf(Y)}"]`), "(2) its list").toBeVisible(SETTLE);
    expect(readsAfter(second).list, "(2) its list query").toContain("page=1&province=48&ward=20194&ward=20242&sort=RENT_DESC");
    expect(await selectedText(order), "(2) the order").toBe(RENT_DESC);
  });

  test("listingSearchBuild_orderBeforeScripts_carriedOutAddressWins (E07S9-D7)", async ({ page }) => {
    const order = page.getByLabel("Xếp theo", { exact: true });
    stub.setListAnswers([ok(twentyCards(), 142, { hasNext: true })]);

    // (1) The order is chosen on the server's HTML, while every script of the page is held; it is carried out once.
    const release = await hold(page, isPageScript);
    await page.goto(`${SEARCH}?province=48`, { waitUntil: "commit" });
    await expect(cardLinks(page.getByRole("main")), "(1) the first list").toHaveCount(20, SETTLE);
    const before = markReads();
    await order.selectOption("rent-desc");
    release();
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&sort=rent-desc$/, SETTLE);
    await expect(order, "(1) the order").toHaveValue("rent-desc");
    await expect.poll(() => readsAfter(before).list, { message: "(1) one list read", ...SETTLE }).toHaveLength(1);

    // (2) A browser may restore what a form held: the first entry, opened again from its address, keeps its own order.
    await page.goto("/trust-policy");
    await page.evaluate(() => window.history.go(-2));
    await expect(page, "(2) the first entry").toHaveURL(/\/rentals\/long-term\?province=48$/, SETTLE);
    await expectHydrated(order);
    expect([new URL(page.url()).search, await order.inputValue()], "(2) after Back").toEqual(["?province=48", ""]);
  });

  test("listingSearchBuild_filtersBeforeScripts_keptAddressWins (E07S9-D7)", async ({ page }) => {
    const first = page.getByRole("checkbox", { name: "Phường Thanh Bình", exact: true });
    const second = page.getByRole("checkbox", { name: "Phường Hải Châu", exact: true });
    const from = page.getByLabel("Từ", { exact: true });
    stub.setListAnswers([ok([X, Y])]);

    // (1) A ward and an amount on the server's HTML, while every script of the page is held: they stay for "Áp dụng".
    const release = await hold(page, isPageScript);
    await page.goto(`${SEARCH}?province=48`, { waitUntil: "commit" });
    await expect(cardLinks(page.getByRole("main")), "(1) the list").toHaveCount(2, SETTLE);
    const before = markReads();
    await first.check();
    await from.fill("5000000");
    release();
    await expectHydrated(from);
    // Another choice renders the form again.
    await second.check();
    await expect(first, "(1) the early ward").toBeChecked();
    await expect(from, "(1) the early amount").toHaveValue("5000000");
    expect(readsAfter(before).list, "(1) nothing searched yet").toEqual([]);
    await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20194&ward=20242&rent-from=5000000$/, SETTLE);

    // (2) A browser may restore what a form held: the first entry, opened again from its address, holds no ward or amount.
    await page.goto("/trust-policy");
    await page.evaluate(() => window.history.go(-2));
    await expect(page, "(2) the first entry").toHaveURL(/\/rentals\/long-term\?province=48$/, SETTLE);
    await expectHydrated(from);
    expect([await first.isChecked(), await second.isChecked(), await from.inputValue()], "(2) after Back").toEqual([false, false, ""]);
  });

  test("listingSearchBuild_provinceBeforeScripts_searchedOnceWithoutWards (E07S9-D7)", async ({ page }) => {
    // The ward belongs to the province that is no longer chosen: it is dropped, as with a change later on.
    const province = page.getByLabel("Tỉnh/thành", { exact: true });
    stub.setListAnswers([ok([X, Y])]);
    const release = await hold(page, isPageScript);
    await page.goto(`${SEARCH}?province=48`, { waitUntil: "commit" });
    await expect(cardLinks(page.getByRole("main")), "the first list").toHaveCount(2, SETTLE);
    const before = markReads();
    await page.getByRole("checkbox", { name: "Phường Hải Châu", exact: true }).check();
    await page.getByLabel("Từ", { exact: true }).fill("5000000");
    await province.selectOption("");
    release();

    await expect(page, "the address").toHaveURL(/\/rentals\/long-term\?rent-from=5000000$/, SETTLE);
    await expect(province, "the province").toHaveValue("");
    await expect.poll(() => readsAfter(before).list, { message: "one list read", ...SETTLE }).toEqual(["page=1&rentFrom=5000000"]);
  });

  test("listingSearchBuild_applyBeforeScripts_filtersSent (E07S9-D7)", async ({ page }) => {
    // The ward, the amount and "Áp dụng", all before any script of the page has run: React carries out the press later.
    stub.setListAnswers([ok([X, Y])]);
    const release = await hold(page, isPageScript);
    await page.goto(`${SEARCH}?province=48`, { waitUntil: "commit" });
    await expect(cardLinks(page.getByRole("main")), "the first list").toHaveCount(2, SETTLE);
    const ward = page.getByRole("checkbox", { name: "Phường Hải Châu", exact: true });
    await ward.check();
    await page.getByLabel("Từ", { exact: true }).fill("5000000");
    await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
    release();

    await expect(page, "the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242&rent-from=5000000$/, SETTLE);
    await expect(ward, "the ward").toBeChecked();
    await expect(page.getByLabel("Từ", { exact: true }), "the amount").toHaveValue("5.000.000");
  });

  test("listingSearchBuild_backWhileSortWaits_orderOfTheAddress (SV-470)", async ({ page }) => {
    // Two entries with the same applied search, because an inverted pair is dropped: Back from the second while its sort
    // waits changes no applied value, only ends the wait.
    const order = page.getByLabel("Xếp theo", { exact: true });
    stub.setListAnswers([ok([X, Y])]);
    await page.goto(`${SEARCH}?province=48`);
    await expectHydrated(order);
    await page.getByLabel("Từ", { exact: true }).fill("9000000");
    await page.getByLabel("Đến", { exact: true }).fill("5000000");
    const releasePair = await hold(page, (url) => url.pathname === SEARCH && url.searchParams.has("rent-from"));
    await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
    // A ward ticked while the pair waits has not been sent: it stays, and the two amounts go (spec 3.7).
    const ward = page.getByRole("checkbox", { name: "Phường Hải Châu", exact: true });
    await ward.check();
    releasePair();
    await expect(page.getByText(RENT_IGNORED, { exact: true }), "the second entry").toBeVisible(SETTLE);
    await expect(page.getByLabel("Từ", { exact: true }), "the amount").toHaveValue("");
    await expect(ward, "the ward").toBeChecked();

    const release = await hold(page, (url) => url.pathname === SEARCH && url.searchParams.get("sort") === "rent-desc");
    await order.selectOption("rent-desc");
    await page.goBack();
    await expect(page, "the first entry").toHaveURL(/\/rentals\/long-term\?province=48$/, SETTLE);
    await expect(order, "the order").toHaveValue("", SETTLE);

    // The late answer of the dropped sort changes nothing. The page aborts it once it has begun, so `finished()` would
    // never return.
    const late = page.waitForResponse((response) => new URL(response.url()).searchParams.get("sort") === "rent-desc", SETTLE);
    release();
    await late;
    await expectHydrated(order);
    expect([new URL(page.url()).search, await order.inputValue()], "after the late answer").toEqual(["?province=48", ""]);
  });

  test("listingSearchBuild_checkedWard_inViewPageNotScrolled (S9-AC-24; SV-391 item 6)", async ({ page }) => {
    // listing-search E07-S9 spec 3.7 "Two small repairs": a ward list longer than its box, the last ward checked: the box
    // opens scrolled to it, and the page itself does not scroll.
    const wards = Array.from({ length: 24 }, (_, index) => ({ code: String(20300 + index), name: `Thử ${index + 1}`, type: "WARD" }));
    stub.setWardsAnswer("48", { status: 200, body: wards });
    stub.setListAnswers([ok([X, Y])]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${SEARCH}?province=48&ward=20323`);
    const last = page.getByRole("checkbox", { name: "Phường Thử 24", exact: true });

    // (1) the checked ward, in view inside its box.
    await expect(last, "(1) checked").toBeChecked(SETTLE);
    await expect(last, "(1) in view").toBeInViewport(SETTLE);
    expect(await page.locator("ul").filter({ has: last }).evaluate((box) => box.scrollTop), "(1) the box scrolled").toBeGreaterThan(0);
    // (2) the page at its top.
    expect(await page.evaluate(() => window.scrollY), "(2) the page not scrolled").toBe(0);
  });

  test("listingSearchBuild_cards_pageDataHoldsOnlyTheCard (S9-AC-61; US-7 AC-4, BR-7)", async ({ request }) => {
    // listing-search E07-S9 spec 3.8: the API sends a card's fees, its date and its type to the web server; the page,
    // its source and its data hold none of them, and no structured data. The values are ASCII, found nowhere else: every
    // real type and its label are in the page's messages, so the type is one no message holds.
    const fee = "Phi gui xe ZQX rieng";
    const date = "2026-11-27";
    const type = "TYPE_ZQX_ONLY_IN_THE_STUB";
    const marked: StubCard = {
      ...card("TD-EEEE-EEEE", "can-ho-zqx", "Can ho ZQX du lieu trang", 6_600_000),
      propertyType: type,
      lastConfirmedOn: date,
      mandatoryFees: [{ name: fee, basis: "AMOUNT", amount: 150_000, currency: "VND", chargeUnit: "PER_VEHICLE_PER_MONTH" }],
    };
    for (const path of ["/", SEARCH]) {
      stub.setListAnswers([ok([marked])]);
      const { response, text } = await raw(request, path);
      const html = unescapeHtml(text);
      expect(response.status(), `status of ${path}`).toBe(200);
      // The control: the card is in the answer.
      expect(html, `the card's title in ${path}`).toContain(marked.title);
      for (const [name, value] of [
        ["fee name", fee],
        ["date", date],
        ["date as a page writes it", "27/11/2026"],
        ["type", type],
      ]) {
        expect(html, `the ${name} in ${path}`).not.toContain(value);
      }
      expect(text, `structured data in ${path}`).not.toContain("application/ld+json");
    }
  });
});
