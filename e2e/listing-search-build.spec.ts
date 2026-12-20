import { type APIRequestContext, type APIResponse, expect, type Locator, type Page, test } from "@playwright/test";

import { type ListAnswer, type PublicListingStub, startPublicListingStub } from "./support/public-listing-stub";

// listing-search E07-S8 (spec 3, 7.2, 7.4, 7.5; S8-AC-17 to S8-AC-24, S8-AC-34, S8-AC-37, S8-AC-39): the search page,
// the home form and the home block's link on a production build, reading the stub (e2e/support/public-listing-stub.ts)
// on the port of API_BASE_URL: the list with the service key and the visitor IP header, the two catalog paths without
// them. The allowed command of the writer runs this file with home-listings-build.spec.ts on one build (E07S8-P2):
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
// of a text; STUB, the stub's records, read after the opening.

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
const SEE_ALL = "Xem tất cả và lọc tin";
const HOME_FORM = "Tìm tin cho thuê theo nơi";
const RENT_ASC = "Giá thấp đến cao";
const RENT_DESC = "Giá cao đến thấp";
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

const rentText = (amount: number): string => `${new Intl.NumberFormat("vi-VN").format(amount)} ₫/tháng`;
const hrefOf = (item: StubCard): string => `/properties/${item.urlWords ? `${item.urlWords}-` : ""}${item.code.toLowerCase()}`;

/** Undoes the HTML escaping React applies to text and attribute values. */
const unescapeHtml = (text: string): string =>
  text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** A RAW read: the trusted visitor IP and a forged X-Forwarded-For, no redirect followed, the answer read to its end. */
async function raw(request: APIRequestContext, path: string): Promise<{ response: APIResponse; text: string }> {
  const response = await request.get(path, { headers: RAW_HEADERS, maxRedirects: 0 });
  return { response, text: await response.text() };
}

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

const cardLinks = (scope: Locator): Locator => scope.locator('a[href^="/properties/"]');

/** The text of the selected option of a select. */
function selectedText(select: Locator): Promise<string> {
  return select.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? "");
}

/** Whether `second` comes after `first` in the document. */
async function follows(page: Page, first: Locator, second: Locator): Promise<boolean> {
  const [a, b] = [await first.elementHandle(), await second.elementHandle()];
  return page.evaluate(
    ([x, y]) => Boolean(x && y && x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING),
    [a, b] as const,
  );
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

  test("listingSearchBuild_pastEnd_redirectsToFirst (S8-AC-19)", async ({ request }) => {
    stub.setListAnswers([ok([], 25)]);
    const before = stub.listReads();
    const { response } = await raw(request, `${SEARCH}?province=48&sort=rent-asc&page=3`);

    // (1) RAW: a temporary redirect to page 1 of the same search.
    expect(response.status(), "(1) status").toBe(307);
    expect(locationOf(response), "(1) the address").toBe(`${SEARCH}?province=48&sort=rent-asc`);
    // (2) STUB: the one read of page 3 that found no card.
    expect(
      stub.listRecords().slice(before).map((record) => record.query),
      "(2) the read",
    ).toEqual(["page=3&province=48&sort=RENT_ASC"]);
  });

  test("listingSearchBuild_readFails_500RetryLater (S8-AC-20)", async ({ page }) => {
    const main = page.getByRole("main");
    const failures: Array<[string, () => void]> = [
      ["list 500", () => stub.setListAnswers([errorAnswer(500, "INTERNAL_ERROR")])],
      ["list 429", () => stub.setListAnswers([errorAnswer(429, "RATE_LIMITED")])],
      ["list dropped", () => stub.setListAnswers(["drop"])],
      [
        "list 307",
        () =>
          stub.setListAnswers([
            { status: 307, body: {}, location: `${apiBaseUrl}/api/v1/public/listings?page=2` },
            ok([X, Y]),
          ]),
      ],
      [
        "province list",
        () => {
          stub.setListAnswers([ok([X, Y])]);
          stub.setProvincesAnswer(errorAnswer(500, "INTERNAL_ERROR"));
        },
      ],
      [
        "ward list",
        () => {
          stub.setListAnswers([ok([X, Y])]);
          stub.setWardsAnswer("48", errorAnswer(500, "INTERNAL_ERROR"));
        },
      ],
    ];
    for (const [name, arrange] of failures) {
      stub.setProvincesAnswer(PROVINCES);
      stub.setWardsAnswer("48", WARDS_48);
      arrange();
      const before = stub.listReads();
      const response = await page.goto(`${SEARCH}?province=48`);

      // (1) the status 500 and the "thử lại sau" texts.
      expect(response?.status(), `(1) status, ${name}`).toBe(500);
      await expect(main.getByText(FAILURE_MESSAGE, { exact: true }), `(1) the message, ${name}`).toBeVisible(SETTLE);
      await expect(main.getByRole("button", { name: "Thử lại" }), `(1) retry, ${name}`).toBeVisible();
      await expect(page.locator('meta[name="robots"]').first(), `(1) noindex, ${name}`).toHaveAttribute("content", /noindex/);
      // (2) never "no listing": no empty sentence, no card.
      await expect(main.getByText(EMPTY_FILTERED, { exact: true }), `(2) no empty sentence, ${name}`).toHaveCount(0);
      await expect(main.getByText(EMPTY_ALL, { exact: true }), `(2) no empty sentence, ${name}`).toHaveCount(0);
      await expect(cardLinks(main), `(2) no card, ${name}`).toHaveCount(0);
      // (3) STUB, after the 307: its one read, the redirect not followed.
      if (name === "list 307") {
        expect(stub.listRecords().slice(before).map((record) => record.query), "(3) one read").toEqual([
          "page=1&province=48",
        ]);
      }
    }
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
    // (1) DOM: X at its first rent; STUB: one read.
    await expect(main.locator(`a[href="${hrefOf(X)}"]`).getByText(rentText(X.monthlyRent.amount), { exact: true }), "(1) X").toBeVisible(SETTLE);
    expect(stub.listReads(), "(1) one read").toBe(beforeA + 1);

    stub.setListAnswers([ok([{ ...X, monthlyRent: { ...X.monthlyRent, amount: R2 } }])]);
    const beforeB = stub.listReads();
    await page.goto(SEARCH);
    // (2) DOM: the changed answer shows on the next opening; STUB: one more read.
    await expect(main.locator(`a[href="${hrefOf(X)}"]`).getByText(rentText(R2), { exact: true }), "(2) the new rent").toBeVisible(SETTLE);
    await expect(main.locator(`a[href="${hrefOf(Y)}"]`), "(2) Y gone").toHaveCount(0);
    expect(stub.listReads(), "(2) one more read").toBe(beforeB + 1);
  });

  test("listingSearchBuild_homeCatalogFails_noForm200 (S8-AC-34)", async ({ page, request }) => {
    const form = page.getByRole("form", { name: HOME_FORM });
    const block = page.locator("#home-listings");

    // (1) the control: with the catalog answering, the form shows with its one province chosen.
    stub.setListAnswers([ok([X, Y])]);
    expect((await page.goto("/"))?.status(), "(1) status").toBe(200);
    await expect(form, "(1) the form").toBeVisible(SETTLE);
    await expect(form.getByLabel("Tỉnh/thành", { exact: true }), "(1) the province chosen").toHaveValue("48");

    // (2) an unreadable or empty catalog: the home page answers 200 without a form or a message.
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
      await expect(cardLinks(block), `(2) the block, ${name}`).toHaveCount(2, SETTLE);
      await expect(page.locator("#home-search"), `(2) the section, ${name}`).toHaveCount(1);
      await expect(page.locator("#home-search form"), `(2) no form, ${name}`).toHaveCount(0);
      await expect(page.getByText("Chọn tỉnh/thành", { exact: true }), `(2) no field, ${name}`).toHaveCount(0);
    }

    // (3) RAW: the page does not wait for the catalog: its shell is prerendered.
    stub.setProvincesAnswer(errorAnswer(500, "INTERNAL_ERROR"));
    const home = await raw(request, "/");
    expect(home.response.status(), "(3) status").toBe(200);
    expect(home.response.headers()["x-nextjs-prerender"], "(3) x-nextjs-prerender").toBe("1");
  });

  test("listingSearchBuild_homeSeeAll_underCardsAndCapNote (S8-AC-37)", async ({ page }) => {
    const block = page.locator("#home-listings");
    const seeAll = block.getByRole("link", { name: SEE_ALL, exact: true });

    // (1) the shown state: one link to the search page, after the cards.
    stub.setListAnswers([ok([X, Y])]);
    await page.goto("/");
    await expect(cardLinks(block), "(1) the cards").toHaveCount(2, SETTLE);
    await expect(seeAll, "(1) one link").toHaveCount(1);
    await expect(seeAll, "(1) its address").toHaveAttribute("href", SEARCH);
    expect(await follows(page, cardLinks(block).last(), seeAll), "(1) after the cards").toBe(true);

    // (2) page 50 with a capped count: the cap sentence keeps its own element and the link follows it on its line.
    stub.setListAnswers([ok(twentyCards(), 1000, { countCapped: true })]);
    await page.goto("/?page=50");
    const cap = block.getByText(HOME_CAP, { exact: true });
    await expect(cap, "(2) the cap sentence").toBeVisible(SETTLE);
    await expect(seeAll, "(2) one link").toHaveCount(1);
    expect(await follows(page, cap, seeAll), "(2) after the cap sentence").toBe(true);
    const line = cap.locator("xpath=..");
    await expect(line.getByRole("link", { name: SEE_ALL, exact: true }), "(2) on the cap line").toHaveCount(1);
  });

  test("listingSearchBuild_homeAndSearchPageN_sameQuery (S8-AC-39)", async ({ request }) => {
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
  });
});
