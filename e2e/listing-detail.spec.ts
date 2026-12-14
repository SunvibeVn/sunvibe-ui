import { expect, test, type Page } from "@playwright/test";

// listing-detail E07-S1 (spec 7): the listing not-found answer of the public listing page, /properties/<segment>.
// Needs no API read: M-1 asks only for segments without a well-formed code, which the page answers without a lookup;
// M-2 runs on a production build with the switch unset, where the page answers before any read. listing-detail E07-S3
// (E07S3-D15) adds M-3, the trust policy page with the switch unset: it needs no API read either, since that page holds
// no listing data.
//
// M-1 runs on `next dev`, whose switch is on unless set to "false" (DP-15 in part). M-2 is @production @build-only: the
// CI job e2e-production runs it on a build with no switch and no API_BASE_URL (DP-17), where a read would fail with 500,
// so its 404 shows that none happened. M-3 is @production @build-only for the same reason as M-2: it runs on that build
// with the switch unset, and on `next dev` the switch is on, so the page answers 200 there. It signs nobody in and sends
// no cookie.

test.use({ trace: "off" });

const NOT_FOUND = {
  heading: "Không tìm thấy tin đăng",
  message: "Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên Sunvibe.",
  home: "Về trang chủ",
  tabTitle: "Không tìm thấy tin đăng | Sunvibe",
} as const;

/** Opens a listing path, checks the listing not-found answer (BR-6) and returns the text of the page's one `main`. */
async function expectListingNotFound(page: Page, path: string): Promise<string> {
  const response = await page.goto(path);

  expect(response?.status(), path).toBe(404);
  const main = page.getByRole("main");
  await expect(main).toHaveCount(1);
  await expect(main.getByRole("heading", { level: 1, name: NOT_FOUND.heading })).toBeVisible();
  await expect(main.getByText(NOT_FOUND.message, { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: NOT_FOUND.home })).toHaveAttribute("href", "/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page).toHaveTitle(NOT_FOUND.tabTitle);
  return (await main.innerText()).trim();
}

test("listingPage_malformedSegment_listingNotFound (M-1, listing-detail DP-15 in part: no well-formed code, no API read)", async ({
  page,
}) => {
  const withoutCode = await expectListingNotFound(page, "/properties/can-ho-khong-co-ma");
  const placeholder = await expectListingNotFound(page, "/properties/placeholder");

  expect(placeholder).toBe(withoutCode);
});

test("listingPage_switchOffByDefault_listingNotFound (M-2, listing-detail DP-17) @production @build-only", async ({ page }) => {
  await expectListingNotFound(page, "/properties/can-ho-chung-cu-td-2222-2222");
});

test("trustPage_switchOffByDefault_notFound (M-3, listing-detail E07S3-D15) @production @build-only", async ({ page }) => {
  // The root not-found answer (E07S3-PL8), not the listing one: only the status and the noindex are checked here.
  const response = await page.goto("/trust-policy");

  expect(response?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
