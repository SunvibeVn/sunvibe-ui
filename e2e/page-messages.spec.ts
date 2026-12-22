import { expect, test, type Page } from "@playwright/test";

// SV-026: each page is sent only the texts its client components read (src/i18n/area-messages.server.ts). A text that is
// missing shows its key and logs MISSING_MESSAGE, in the build as in dev; area-messages.test.ts checks every page from the
// source, and this spec what a browser shows without an API: the public and sign-in pages, the 404 page, and the screen
// of a signed-in page whose session cannot be read. What stands behind a session is left to the suites that sign in.
//
// Runs on `next dev` and on a build: E2E_SERVER=production npm run e2e -- --grep @production. It signs nobody in and
// keeps only the throwaway hint cookie.

/** The hint cookie (browser-cookies.ts): `__Host-` only on a production build. Its value is never checked on the server. */
const HINT_COOKIE = `${process.env.E2E_SERVER === "production" ? "__Host-" : ""}sv_signed_in=throwaway-generation`;
/** A key of messages/vi.json or en.json shown as text, such as "Session.loading". */
const SHOWN_KEY =
  /\b(?:OwnerIntake|Session|WorkspaceEntry|SiteError|Listing(?:Detail|Search|Publish)|Workspace|OwnerLeads|InventoryIntake)\.[a-z]\w*/;
const SESSION_UNREAD = "We couldn't reach the server to restore your session.";

test.use({ trace: "off" });

/** Collects what next-intl reports; call before `goto`. */
function watchMissing(page: Page): string[] {
  const missing: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("MISSING_MESSAGE")) missing.push(message.text());
  });
  return missing;
}

for (const path of ["/", "/list-with-us", "/login", "/sign-up", "/forgot-password", "/khong-co-trang-nay"]) {
  test(`pageMessages_${path}_noTextIsMissing @production`, async ({ page }) => {
    const missing = watchMissing(page);

    await page.goto(path);

    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page).toHaveURL(path);
    expect(await page.locator("body").innerText()).not.toMatch(SHOWN_KEY);
    expect(missing).toEqual([]);
  });
}

for (const path of ["/account", "/account/property-confirmations", "/workspace"]) {
  test(`pageMessages_${path}_sessionUnread_noTextIsMissing @production`, async ({ page }) => {
    test.setTimeout(60_000);
    // The answer a browser gets from an API that is down for maintenance; a build with an http API URL sends no call.
    await page.route("**/api/v1/**", (route) => route.fulfill({ status: 503, body: "" }));
    // Set in the page, as the app does: Playwright refuses a `__Host-` cookie for http.
    await page.goto("/");
    await page.evaluate((cookie) => {
      document.cookie = `${cookie}; Path=/; SameSite=Lax${cookie.startsWith("__Host-") ? "; Secure" : ""}`;
    }, HINT_COOKIE);
    const missing = watchMissing(page);

    await page.goto(path);

    // The network failure a stub without CORS headers makes is tried again for about 12 s.
    await expect(page.getByText(SESSION_UNREAD).first()).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(path);
    expect(await page.locator("body").innerText()).not.toMatch(SHOWN_KEY);
    expect(missing).toEqual([]);
  });
}

test("pageMessages_areSentWhereTheyAreRead_andNowhereElse @production", async ({ request }) => {
  /** The page data comes in several scripts, cut anywhere: joined before the search. */
  const pageData = async (path: string) =>
    (await (await request.get(path)).text()).replace(/"\]\)<\/script><script[^>]*>self\.__next_f\.push\(\[1,"/g, "");
  const isSent = async (path: string, namespace: string) =>
    (await pageData(path)).includes(`\\"${namespace}\\":{`);

  expect(await isSent("/list-with-us", "OwnerIntake"), "/list-with-us").toBe(true);
  expect(await isSent("/login", "SiteError"), "/login").toBe(true);
  for (const path of ["/", "/login", "/khong-co-trang-nay"]) {
    expect(await isSent(path, "OwnerIntake"), `OwnerIntake on ${path}`).toBe(false);
    expect(await isSent(path, "Home"), `Home on ${path}`).toBe(false);
  }
  expect(await isSent("/login", "ListingDetail"), "ListingDetail on /login").toBe(false);
});
