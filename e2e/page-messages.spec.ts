import { expect, test, type Page } from "@playwright/test";

// SV-026: each page is sent only the texts its client components read (src/i18n/area-messages.server.ts). A text that is
// missing shows its key and logs MISSING_MESSAGE, in the build as in dev; area-messages.test.ts checks every page from the
// source, and this spec what a browser shows without an API: the public and sign-in pages, the 404 page, and the screen
// of a signed-in page whose session cannot be read. What stands behind a session is left to the suites that sign in.
//
// Runs on `next dev` and on a build: E2E_SERVER=production npm run e2e -- --grep @production. It signs nobody in and
// keeps only the throwaway hint cookie. /sign-up is the closed notice on the build of @production (SV-136) and the form on
// `next dev` and on the build of @sign-up-open-build.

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
  test(`pageMessages_${path}_noTextIsMissing @production${path === "/sign-up" ? " @sign-up-open-build" : ""}`, async ({ page }) => {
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

/** The page data comes in several scripts, cut anywhere: joined before a search. */
const joined = (html: string) => html.replace(/"\]\)<\/script><script[^>]*>self\.__next_f\.push\(\[1,"/g, "");

// SV-412: the staff texts are one script that the browser keeps. As page data they were in every workspace page, and twice
// in a page with an id in its address: Next adds the page's prefetch data to what it renders per request.
test("pageMessages_workspacePages_holdNoStaffTexts @production", async ({ request }) => {
  const id = "0190aaaa-0000-7000-8000-000000000001";
  for (const path of ["/workspace/owner-leads", `/workspace/owner-leads/${id}`, `/workspace/inventory-cases/${id}`]) {
    // Without the hint cookie the proxy answers with the login page.
    const response = await request.get(path, { headers: { cookie: HINT_COOKIE } });
    expect(new URL(response.url()).pathname).toBe(path);
    const page = joined(await response.text());

    expect(page, path).toContain('<div lang="en">');
    for (const namespace of ["Workspace", "OwnerLeads", "InventoryIntake", "ListingPublish"]) {
      expect(page.includes(`\\"${namespace}\\":{`), `${namespace} on ${path}`).toBe(false);
    }
  }
});

test("pageMessages_staffTexts_areOneScript_onWorkspacePagesOnly @production @build-only", async ({ request }) => {
  /** OwnerLeads.empty.mine in messages/en.json. */
  const STAFF_TEXT = "You have no leads yet. New leads assigned to you will show here.";
  const holdsText = new Map<string, boolean>();
  const staffScripts = async (path: string) => {
    const response = await request.get(path, { headers: { cookie: HINT_COOKIE } });
    expect(new URL(response.url()).pathname).toBe(path);
    const scripts = new Set((await response.text()).match(/\/_next\/static\/[\w./~-]+\.js/g));
    for (const script of scripts) {
      if (!holdsText.has(script)) holdsText.set(script, (await (await request.get(script)).text()).includes(STAFF_TEXT));
    }
    return [...scripts].filter((script) => holdsText.get(script));
  };

  const onTheList = await staffScripts("/workspace/owner-leads");
  expect(onTheList).toHaveLength(1);
  const id = "0190aaaa-0000-7000-8000-000000000001";
  for (const path of [`/workspace/owner-leads/${id}`, "/workspace/surveys", `/workspace/listings/${id}`]) {
    expect(await staffScripts(path), path).toEqual(onTheList);
  }
  for (const path of ["/", "/account", "/account/property-confirmations"]) expect(await staffScripts(path), path).toEqual([]);
});

test("pageMessages_areSentWhereTheyAreRead_andNowhereElse @production", async ({ request }) => {
  const pageData = async (path: string) => joined(await (await request.get(path)).text());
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
