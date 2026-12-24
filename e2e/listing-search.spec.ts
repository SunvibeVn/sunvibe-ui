import { type APIResponse, expect, type Locator, type Page, test } from "@playwright/test";

import { API_UNAVAILABLE_REASON, isApiAvailable } from "./support/api";

// listing-search E07-S8 (spec 3, 7.2 to 7.5; S8-AC-11 to S8-AC-39): the long-term rental search page, its entries
// (/rentals, the home place form, the listing not-found answer) and the not-found answers of /rentals/short-term and
// /for-sale. Main suite on `next dev`, whose switch is on unless set to "false". Data-independent: the shared database
// may hold any number of shown listings, so a test waits for a card or an empty sentence, never for a given card. The
// catalog is the seed migration's (V202610161101): province 48 "Đà Nẵng" and among its wards 20242 "Hải Châu" (WARD),
// one province, so the home form's "Khu vực" lists the wards of Đà Nẵng (listing-search E07-S9 spec 3.2).
//
// List reads of the API (E07S8-P5: at most 20 in this file, each opening of / included, since the home block reads the
// list): rootPage 1, provinceAndWard 3, wardWithoutProvince 1, invalidValues 1, sort 3 (the third only if Back reads
// again), malformedPage 1, noSidewaysScroll 1 (one opening, resized), phoneControls 2, noCookieSet 2, listingNotFound 1,
// homeForm 2, homeBlockAndSearchPageOne 2: 20. The redirect of /rentals and the not-found answers read no list; a
// malformed page reads one, on the page 1 it opens. Catalog reads are not rate limited (spec 4.2).
//
// The last test runs only against a build, the CI one (switch off, no API): E2E_SERVER=production npm run e2e -- --grep
// @production (E07S8-P4). Nothing here signs in, sends a cookie or types personal data.

test.use({ trace: "off" });

const MAIN_TITLE = "Tin cho thuê";
const PAGE_TITLE = "Tin cho thuê | 43space";
const PROVINCE = { code: "48", name: "Đà Nẵng" } as const;
const WARD = { code: "20242", text: "Phường Hải Châu" } as const;
const PROVINCE_TITLE = `Tin cho thuê tại ${PROVINCE.name}`;
const WARD_TITLE = `Tin cho thuê tại ${WARD.text}, ${PROVINCE.name}`;
const EMPTY_ALL = "Hiện chưa có tin cho thuê nào trên 43space.";
const EMPTY_FILTERED = "Không có tin nào khớp bộ lọc của bạn.";
const TRUST_LINK = "43space kiểm tra những gì?";
const LATEST = "Ngày xác nhận gần nhất";
const RENT_ASC = "Giá thấp đến cao";
const RENT_DESC = "Giá cao đến thấp";
const SEARCH_LINK = "Tìm căn thuê";
const NOT_FOUND_HEADING = "Không tìm thấy tin đăng";
const HOME_FORM = "Tìm căn hộ cho thuê";
/** The count line: "{n} tin" in Vietnamese digits, or "Hơn 1.000 tin". */
const COUNT_LINE = /^(\d{1,3}(\.\d{3})* tin|Hơn 1\.000 tin)$/;
/** The first assertion of an opening: the page renders after its reads, which may take up to 10 s each. */
const SETTLE = { timeout: 20_000 };

const searchMain = (page: Page): Locator => page.getByRole("main");

/** The card links of the search page's results, or of the home block: the title link in each card's heading. */
const cardLinks = (scope: Locator): Locator => scope.locator(':is(h2, h3) > a[href^="/properties/"]');

/** A settled search page: a card link or one of the two empty sentences. */
function settled(page: Page): Locator {
  const main = searchMain(page);
  return cardLinks(main)
    .or(main.getByText(EMPTY_ALL, { exact: true }))
    .or(main.getByText(EMPTY_FILTERED, { exact: true }))
    .first();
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
  return [...values][0];
}

/** The path and query of an absolute or relative address. */
function pathAndQuery(href: string): string {
  const url = new URL(href, "http://origin.test");
  return `${url.pathname}${url.search}`;
}

/** The [href] of each card link, in document order. */
function hrefsOf(links: Locator): Promise<string[]> {
  return links.evaluateAll((elements) => elements.map((element) => element.getAttribute("href") ?? ""));
}

/** The text of the selected option of a select. */
function selectedText(select: Locator): Promise<string> {
  return select.evaluate((element) => {
    const chosen = (element as HTMLSelectElement).selectedOptions[0];
    return chosen?.textContent?.trim() ?? "";
  });
}

test("listingSearch_rentals_redirectsWithoutQuery (S8-AC-11)", async ({ request }) => {
  // No read: the redirect is decided from the switch only.
  for (const path of ["/rentals?province=48&ward=20242&x=1", "/rentals"]) {
    const response = await request.get(path, { maxRedirects: 0 });

    expect(response.status(), `(1) a temporary redirect, ${path}`).toBe(307);
    expect(pathAndQuery(locationOf(response)), `(2) to the search page without a query, ${path}`).toBe("/rentals/long-term");
  }
});

test("listingSearch_shortTermAndForSale_notFound (S8-AC-26, S8-AC-31)", async ({ page }) => {
  for (const path of ["/rentals/short-term", "/for-sale"]) {
    const response = await page.goto(path);

    // (1) the listing not-found answer, never the search page.
    expect(response?.status(), `(1) status of ${path}`).toBe(404);
    const main = searchMain(page);
    await expect(main.getByRole("heading", { level: 1, name: NOT_FOUND_HEADING }), `(1) ${path}`).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: MAIN_TITLE }), `(1) no search page at ${path}`).toHaveCount(0);
    // (2) with the switch on, "Tìm căn thuê" to the search page after "Về trang chủ".
    await expect(main.getByRole("link", { name: SEARCH_LINK }), `(2) the search link of ${path}`).toHaveAttribute(
      "href",
      "/rentals/long-term",
    );
    const names = await main.getByRole("link").evaluateAll((links) => links.map((link) => link.textContent?.trim() ?? ""));
    expect(names.indexOf("Về trang chủ"), `(2) "Về trang chủ" at ${path}`).toBeGreaterThanOrEqual(0);
    expect(names.indexOf(SEARCH_LINK), `(2) after "Về trang chủ" at ${path}`).toBeGreaterThan(names.indexOf("Về trang chủ"));
    await expect(page.locator('meta[name="robots"]'), `(3) noindex at ${path}`).toHaveAttribute("content", /noindex/);
  }
});

test.describe("the search page with the local API", () => {
  test.beforeEach(async () => {
    test.skip(!(await isApiAvailable()), API_UNAVAILABLE_REASON);
  });

  test("listingSearch_rootPage_titleTrustLinkAndOrder (S8-AC-12)", async ({ page }) => {
    const response = await page.goto("/rentals/long-term");

    // (1) the status, the main title and the tab title.
    expect(response?.status(), "(1) status").toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: MAIN_TITLE, exact: true }), "(1) the h1").toBeVisible(SETTLE);
    await expect(page, "(1) the tab title").toHaveTitle(PAGE_TITLE);
    // (2) the trust link.
    await expect(page.getByRole("link", { name: TRUST_LINK, exact: true }), "(2) the trust link").toHaveAttribute(
      "href",
      "/trust-policy",
    );
    // (3) a card or the empty sentence, then the count line and the order in use, in either state.
    await expect(settled(page), "(3) a settled state").toBeVisible();
    await expect(searchMain(page).getByText(COUNT_LINE), "(3) the count line").toHaveCount(1);
    const order = page.getByLabel("Xếp theo", { exact: true });
    expect(await selectedText(order), "(3) the order in use").toBe(LATEST);
    // (4) at most 20 cards; noindex, follow.
    expect(await cardLinks(searchMain(page)).count(), "(4) at most 20 cards").toBeLessThanOrEqual(20);
    await expect(page.locator('meta[name="robots"]'), "(4) noindex, follow").toHaveAttribute("content", "noindex, follow");
  });

  test("listingSearch_provinceAndWard_addressTitleChips (S8-AC-13, S8-AC-15)", async ({ page }) => {
    await page.goto("/rentals/long-term");
    await expect(page.getByRole("heading", { level: 1, name: MAIN_TITLE, exact: true })).toBeVisible(SETTLE);

    // (1) choosing the province opens its page: address, title, results.
    await page.getByLabel("Tỉnh/thành", { exact: true }).selectOption(PROVINCE.code);
    await expect(page, "(1) the province's address").toHaveURL(/\/rentals\/long-term\?province=48$/, SETTLE);
    await expect(page.getByRole("heading", { level: 1, name: PROVINCE_TITLE, exact: true }), "(1) the title").toBeVisible(SETTLE);
    await expect(settled(page), "(1) the results").toBeVisible();

    // (2) one ward checked and applied.
    await page.getByRole("checkbox", { name: WARD.text, exact: true }).check();
    await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
    await expect(page, "(2) the ward's address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242$/, SETTLE);
    await expect(page.getByRole("heading", { level: 1, name: WARD_TITLE, exact: true }), "(2) the title").toBeVisible(SETTLE);
    await expect(settled(page), "(2) the results").toBeVisible();

    // (3) the chips of the two applied filters, each removing its filter, and "Xóa mọi bộ lọc".
    const chips = page.getByRole("list", { name: "Bộ lọc đang áp" });
    await expect(chips.getByRole("link", { name: `Bỏ bộ lọc ${PROVINCE.name}` }), "(3) the province chip").toHaveAttribute(
      "href",
      "/rentals/long-term",
    );
    await expect(chips.getByRole("link", { name: `Bỏ bộ lọc ${WARD.text}` }), "(3) the ward chip").toHaveAttribute(
      "href",
      "/rentals/long-term?province=48",
    );
    await expect(page.getByRole("link", { name: "Xóa mọi bộ lọc", exact: true }), "(3) clear all").toHaveAttribute(
      "href",
      "/rentals/long-term",
    );
  });

  test("listingSearch_wardWithoutProvince_provinceFromCatalog (S8-AC-13, E-12)", async ({ page }) => {
    const response = await page.goto("/rentals/long-term?ward=20242");

    // (1) the ward's province comes from the catalog's ward lists: the title and the chips name both.
    expect(response?.status(), "(1) status").toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: WARD_TITLE, exact: true }), "(1) the title").toBeVisible(SETTLE);
    await expect(settled(page), "(1) the results").toBeVisible();
    // (2) the filter form shows the province chosen and the ward checked.
    await expect(page.getByLabel("Tỉnh/thành", { exact: true }), "(2) the province").toHaveValue(PROVINCE.code);
    await expect(page.getByRole("checkbox", { name: WARD.text, exact: true }), "(2) the ward").toBeChecked();
    // (3) the canonical address holds the province.
    await expect(page.locator('link[rel="canonical"]'), "(3) the canonical").toHaveAttribute(
      "href",
      /\/rentals\/long-term\?province=48&ward=20242$/,
    );
  });

  test("listingSearch_invalidValues_ignoredCanonicalDeclared (S8-AC-14)", async ({ page }) => {
    const response = await page.goto("/rentals/long-term?x=1&ward=zz!&province=48&ward=&sort=bogus&ward=20242&ward=20242&page=1");

    // (1) no error page: the valid values apply, the others are ignored.
    expect(response?.status(), "(1) status").toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: WARD_TITLE, exact: true }), "(1) the title").toBeVisible(SETTLE);
    await expect(settled(page), "(1) the results").toBeVisible();
    expect(await selectedText(page.getByLabel("Xếp theo", { exact: true })), "(1) the default order").toBe(LATEST);
    // (2) the canonical address holds only the applied values, in the fixed order.
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(pathAndQuery(canonical ?? ""), "(2) the canonical").toBe("/rentals/long-term?province=48&ward=20242");
  });

  test("listingSearch_sort_inAddressPageOne (S8-AC-16, E07S8-P18)", async ({ page }) => {
    await page.goto("/rentals/long-term?province=48&ward=20242");
    await expect(page.getByRole("heading", { level: 1, name: WARD_TITLE, exact: true })).toBeVisible(SETTLE);
    const order = page.getByLabel("Xếp theo", { exact: true });

    // (1) choosing an order puts it in the address, page 1 (no page key), and shows it selected.
    await order.selectOption({ label: RENT_ASC });
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242&sort=rent-asc$/, SETTLE);
    await expect(settled(page), "(1) the results").toBeVisible(SETTLE);
    await expect.poll(() => selectedText(order), { message: "(1) the order selected" }).toBe(RENT_ASC);

    // (2) Back returns to the previous search, with its order.
    await page.goBack();
    await expect(page, "(2) the previous address").toHaveURL(/\/rentals\/long-term\?province=48&ward=20242$/, SETTLE);
    await expect.poll(() => selectedText(order), { message: "(2) the previous order", ...SETTLE }).toBe(LATEST);
  });

  test("listingSearch_malformedPage_opensFirst (S8-AC-19)", async ({ page }) => {
    // The first answer's status and noindex are read on a build (listing-search-build.spec.ts), not here. The opening
    // does not wait for the load of that answer, because the browser moves on at once.
    await page.goto("/rentals/long-term?province=48&sort=rent-desc&page=abc", { waitUntil: "commit" });

    // (1) the browser goes on to page 1 of the same filters and order.
    await expect(page, "(1) the address").toHaveURL(/\/rentals\/long-term\?province=48&sort=rent-desc$/, SETTLE);
    await expect(settled(page), "(1) the results").toBeVisible(SETTLE);
    // (2) the order in use.
    expect(await selectedText(page.getByLabel("Xếp theo", { exact: true })), "(2) the order").toBe(RENT_DESC);
  });

  test("listingSearch_noSidewaysScroll_threeWidths (S8-AC-27)", async ({ page }) => {
    // One opening, resized: the province's ward list holds the longest texts of the page.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/rentals/long-term?province=48");
    await expect(page.getByRole("heading", { level: 1, name: PROVINCE_TITLE, exact: true })).toBeVisible(SETTLE);

    // (1) From tablet the filters are the left column, not a toggle: at 1440 px, before any click on "Bộ lọc", the
    // panel is still closed and the province select shows (spec 3.4; ui-ux-review "Filters are reachable").
    const filterPanel = searchMain(page).locator("details");
    expect(await filterPanel.evaluate((details) => (details as HTMLDetailsElement).open), "(1) the panel closed at 1440px").toBe(false);
    await expect(page.getByLabel("Tỉnh/thành", { exact: true }), "(1) the province select at 1440px").toBeVisible();

    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("heading", { level: 1 }), `(2) the h1 at ${width}px`).toBeVisible();
      expect(await page.locator('select[name="province"]').count(), `(2) the filter controls at ${width}px`).toBeGreaterThan(0);
      // Below 760 px the filters sit in "Bộ lọc", closed: opened, so its ward list is measured too.
      const summary = page.getByText("Bộ lọc", { exact: true });
      if (await summary.isVisible()) {
        const panel = page.locator("details").filter({ has: summary });
        if (!(await panel.evaluate((details) => (details as HTMLDetailsElement).open))) await summary.click();
        await expect(page.getByRole("checkbox").first(), `(3) the ward list at ${width}px`).toBeVisible();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `(4) sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
    }
  });

  test("listingSearch_phoneControls_16px (S8-AC-27, UF-11)", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const fontSizes = (selects: Locator) =>
      selects.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).fontSize));

    // (1) the search page's selects: the province and the order at least.
    await page.goto("/rentals/long-term");
    await expect(page.getByRole("heading", { level: 1, name: MAIN_TITLE, exact: true })).toBeVisible(SETTLE);
    const pageSelects = searchMain(page).locator("select");
    expect(await pageSelects.count(), "(1) selects of the search page").toBeGreaterThanOrEqual(2);
    for (const size of await fontSizes(pageSelects)) expect(size, "(1) a select of the search page").toBe("16px");

    // (2) the home form's selects.
    await page.goto("/");
    const form = page.getByRole("form", { name: HOME_FORM });
    await expect(form, "(2) the home form").toBeVisible(SETTLE);
    const formSelects = form.locator("select");
    expect(await formSelects.count(), "(2) selects of the home form").toBeGreaterThanOrEqual(1);
    for (const size of await fontSizes(formSelects)) expect(size, "(2) a select of the home form").toBe("16px");
  });

  test("listingSearch_noCookieSet (S8-AC-28, BR-13)", async ({ page }) => {
    await page.goto("/rentals/long-term?province=48");
    await expect(page.getByRole("heading", { level: 1, name: PROVINCE_TITLE, exact: true }), "(1) the h1").toBeVisible(SETTLE);
    // (2) a form used: the order.
    await page.getByLabel("Xếp theo", { exact: true }).selectOption({ label: RENT_DESC });
    await expect(page, "(2) the address").toHaveURL(/sort=rent-desc$/, SETTLE);
    await expect(settled(page), "(2) the results").toBeVisible(SETTLE);

    // (3) no cookie, nothing in the tab's storage.
    expect(await page.context().cookies(), "(3) cookies").toEqual([]);
    expect(
      await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })),
      "(3) storage",
    ).toEqual({ local: 0, session: 0 });
  });

  test("listingSearch_listingNotFound_linksToSearch (S8-AC-31)", async ({ page }) => {
    // A segment without a well-formed code: the listing not-found answer without a lookup.
    const response = await page.goto("/properties/can-ho-khong-co-ma");
    expect(response?.status(), "(1) status").toBe(404);
    const main = searchMain(page);
    await expect(main.getByRole("link", { name: "Về trang chủ" }), "(1) the home link").toHaveAttribute("href", "/");
    const search = main.getByRole("link", { name: SEARCH_LINK });
    await expect(search, "(1) the search link").toHaveAttribute("href", "/rentals/long-term");

    // (2) it opens the search page.
    await search.click();
    await expect(page, "(2) the search page").toHaveURL(/\/rentals\/long-term$/, SETTLE);
    await expect(page.getByRole("heading", { level: 1, name: MAIN_TITLE, exact: true }), "(2) the h1").toBeVisible(SETTLE);
  });

  // Replaces listingSearch_homeForm_opensSearchWithPlace (listing-search E07-S9 spec 3.3; BR-20).
  test("listingSearch_homeForm_searchesInPlace (S9-AC-28, S9-AC-37, S9-AC-56)", async ({ page }) => {
    await page.goto("/");
    const form = page.getByRole("form", { name: HOME_FORM });
    const block = page.locator("#home-listings");

    // (1) the form in #home-search, its two boxes and "Tìm kiếm".
    await expect(form, "(1) the form").toBeVisible(SETTLE);
    expect(await form.evaluate((element) => element.closest("#home-search") !== null), "(1) in #home-search").toBe(true);
    const area = form.getByLabel("Khu vực", { exact: true });
    const range = form.getByLabel("Khoảng giá", { exact: true });

    // (2) "Tìm kiếm" searches the chosen ward and range on the home page: its address, the results row, the boxes.
    await area.selectOption(`ward:${WARD.code}`);
    await range.selectOption("range2");
    await form.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await expect(page, "(2) the address").toHaveURL(/\/\?ward=20242&rent-from=5000000&rent-to=7999999$/, SETTLE);
    await expect(block.getByText(/^Tìm thấy (\d{1,3}(\.\d{3})*|hơn 1\.000) căn hộ$/), "(2) the results row").toBeVisible(SETTLE);
    await expect(area, "(2) the area").toHaveValue(`ward:${WARD.code}`);
    await expect(range, "(2) the range").toHaveValue("range2");

    // (3) no cookie, nothing in the tab's storage (BR-13).
    expect(await page.context().cookies(), "(3) cookies").toEqual([]);
    expect(
      await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })),
      "(3) storage",
    ).toEqual({ local: 0, session: 0 });
  });

  test("listingSearch_homeBlockAndSearchPageOne_sameCards (S8-AC-39)", async ({ page }) => {
    // (1) the home block's page 1: its cards, or its empty sentence.
    await page.goto("/");
    const block = page.locator("#home-listings");
    await expect(
      cardLinks(block).or(block.getByText("Hiện chưa có tin cho thuê nào.", { exact: true })).first(),
      "(1) the block settled",
    ).toBeVisible(SETTLE);
    const home = await hrefsOf(cardLinks(block));

    // (2) the unfiltered search page's page 1: the same cards in the same order.
    await page.goto("/rentals/long-term");
    await expect(settled(page), "(2) the page settled").toBeVisible(SETTLE);
    expect(await hrefsOf(cardLinks(searchMain(page))), "(2) the same cards").toEqual(home);
  });
});

test("listingSearch_switchOffBuild_noPageNoFormNoLink (S8-AC-29, E07S8-P4) @production @build-only", async ({ page, request }) => {
  // The CI build: the switch unset (off), no API. Nothing here reads the API.
  for (const path of ["/rentals", "/rentals/long-term", "/rentals/long-term?province=48"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `(1) ${path}`).toBe(404);
  }

  // (2) the listing not-found answer without "Tìm căn thuê".
  const notFound = await page.goto("/rentals/long-term");
  expect(notFound?.status(), "(2) status").toBe(404);
  await expect(searchMain(page).getByRole("heading", { level: 1, name: NOT_FOUND_HEADING }), "(2) heading").toBeVisible();
  await expect(page.getByRole("link", { name: SEARCH_LINK }), "(2) no search link").toHaveCount(0);
  await page.goto("/properties/can-ho-khong-co-ma");
  await expect(page.getByRole("link", { name: SEARCH_LINK }), "(2) no search link on a listing path").toHaveCount(0);

  // (3) the home page: no form, no search link.
  const home = await page.goto("/");
  expect(home?.status(), "(3) status of /").toBe(200);
  await expect(page.locator("#home-search"), "(3) the search section").toHaveCount(1);
  await expect(page.locator("#home-search form"), "(3) no form").toHaveCount(0);
  await expect(page.getByRole("link", { name: "Xem tất cả và lọc tin" }), "(3) no see-all link").toHaveCount(0);
});
