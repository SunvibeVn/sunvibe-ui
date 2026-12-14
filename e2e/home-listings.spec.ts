import { expect, type Locator, type Page, test } from "@playwright/test";

// listing-search E07-S13 (spec E07S13-D1, D2, D3, D4, D19; AC-1, AC-7, AC-10): the home page section of shown listings.
// The first two tests run on `next dev` with the local API (dev profile) and are data-independent: the shared database
// may hold any number of shown listings, or the API may fail, so they wait for a settled state (a card link, the empty
// sentence or the failure sentence), never for a given card. List reads of the API: one per opening, so three on
// `next dev` (one in the first test, two in the second); the third test reads none (the switch is off). The first test
// also opens the trust policy page from the block's link (listing-detail E07S3-D16), which reads no API.
//
// The third runs only against a build, the CI one (switch off): E2E_SERVER=production npm run e2e -- --grep @production.
// It signs nobody in and sends no cookie.

const TITLE = "Tin cho thuê dài hạn";
const LOADING = "Đang tải danh sách tin…";
const EMPTY = "Hiện chưa có tin cho thuê nào.";
const FAILED = "Chưa tải được danh sách tin. Vui lòng thử lại sau ít phút.";
const TRUST_LINK = "43Space kiểm tra những gì?";
const TRUST_TITLE = "Chính sách niềm tin";
/** The first assertion of an opening waits for the hole: the read may take up to 10 s (BR-16). */
const SETTLE = { timeout: 15_000 };

test.use({ trace: "off" });

/** A settled state of the block: a card link, the empty sentence or the failure sentence (spec section 5). */
function settled(block: Locator): Locator {
  return block
    .locator('a[href^="/properties/"]')
    .or(block.getByText(EMPTY, { exact: true }))
    .or(block.getByText(FAILED, { exact: true }))
    .first();
}

function homeListings(page: Page): Locator {
  return page.locator("#home-listings");
}

test("homeListings_switchOn_sectionPlacedAndSettles (AC-1, AC-7)", async ({ page }) => {
  await page.goto("/");
  const block = homeListings(page);

  // (1) DOM: the section's title.
  await expect(block.getByRole("heading", { level: 2, name: TITLE }), "(1) the title").toBeVisible(SETTLE);

  // (2) DOM: after the features section and before the call to action (E07S13-D1).
  const placement = await page.evaluate(() => {
    const section = document.getElementById("home-listings");
    const features = document.getElementById("features");
    const cta = Array.from(document.querySelectorAll("a")).find((link) => link.textContent?.trim() === "Join the Waitlist");
    if (!section || !features || !cta) return { found: false, afterFeatures: false, beforeCta: false };
    return {
      found: true,
      afterFeatures: Boolean(features.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING),
      beforeCta: Boolean(section.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  expect(placement, "(2) the placement").toEqual({ found: true, afterFeatures: true, beforeCta: true });

  // (3) DOM: the page keeps its one h1.
  await expect(page.locator("h1"), "(3) one h1").toHaveCount(1);

  // (4) DOM: a settled state.
  await expect(settled(block), "(4) a settled state").toBeVisible(SETTLE);

  // (5) DOM, after (4): the loading sentence is gone.
  await expect(block.getByText(LOADING, { exact: true }), "(5) no loading sentence").toHaveCount(0);

  // (6) DOM: the link to the trust policy page in the block (listing-detail E07S3-D16), and it opens that page.
  const trustLink = block.getByRole("link", { name: TRUST_LINK, exact: true });
  await expect(trustLink, "(6) the trust link").toHaveAttribute("href", "/trust-policy");
  await trustLink.click();
  await expect(page, "(6) the trust page's address").toHaveURL(/\/trust-policy$/);
  await expect(page.getByRole("heading", { level: 1, name: TRUST_TITLE }), "(6) the trust page's title").toBeVisible();
});

test("homeListings_otherParams_200WithBlock (AC-10, E07S13-D2)", async ({ page, baseURL }) => {
  for (const path of ["/?page=abc", "/?type=APARTMENT"]) {
    const response = await page.goto(path);

    // (1) the answer's status.
    expect(response?.status(), `(1) status of ${path}`).toBe(200);
    // (2) no redirect: the address requested stays.
    await expect(page, `(2) the address of ${path}`).toHaveURL(new URL(path, baseURL).href);
    // (3) DOM: a settled state.
    await expect(settled(homeListings(page)), `(3) a settled state of ${path}`).toBeVisible(SETTLE);
  }
});

test("homeListings_switchOffBuild_noSectionNoCanonical (E07S13-D3, E-20) @production @build-only", async ({ page, request }) => {
  const response = await page.goto("/");

  // (1) the answer's status.
  expect(response?.status(), "(1) status of /").toBe(200);
  // (2) DOM over the page: no section.
  await expect(page.locator("#home-listings"), "(2) no section").toHaveCount(0);
  // (3) VISIBLE: none of the section's sentences; the messages travel in the page data, which getByText does not read.
  for (const sentence of [TITLE, LOADING, EMPTY, FAILED, TRUST_LINK]) {
    await expect(page.getByText(sentence), `(3) ${sentence}`).toHaveCount(0);
  }
  // (4) RAW head: no canonical link.
  const html = await (await request.get("/")).text();
  expect(html, "(4) no canonical link").not.toMatch(/<link\b[^>]*\brel="canonical"/);
});
