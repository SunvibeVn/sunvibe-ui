import { expect, test } from "@playwright/test";

// SV-026: each page is sent only the texts its client components read (src/i18n/area-messages.server.ts). A text that is
// missing shows its key and logs MISSING_MESSAGE, in the build as in dev; area-messages.test.ts checks every page from the
// source, and this spec the pages a guest can open. Needs no API.
//
// Runs on `next dev` and on a build: E2E_SERVER=production npm run e2e -- --grep @production

/** The hint cookie (browser-cookies.ts): `__Host-` only on a production build. Its value is never checked on the server. */
const HINT_COOKIE = `${process.env.E2E_SERVER === "production" ? "__Host-" : ""}sv_signed_in=throwaway-generation`;
/** A key of messages/vi.json or en.json shown as text, such as "Session.loading". */
const SHOWN_KEY =
  /\b(?:OwnerIntake|Session|WorkspaceEntry|SiteError|Listing(?:Detail|Search|Publish)|Workspace|OwnerLeads|InventoryIntake)\.[a-z]\w*/;

test.use({ trace: "off" });

const PAGES = [
  { path: "/", signedIn: false },
  { path: "/list-with-us", signedIn: false },
  { path: "/login", signedIn: false },
  { path: "/sign-up", signedIn: false },
  { path: "/forgot-password", signedIn: false },
  { path: "/khong-co-trang-nay", signedIn: false },
  { path: "/account", signedIn: true },
  { path: "/account/property-confirmations", signedIn: true },
  { path: "/verify-phone", signedIn: true },
  { path: "/workspace", signedIn: true },
];

for (const { path, signedIn } of PAGES) {
  test(`pageMessages_${path}_noTextIsMissing @production`, async ({ page }) => {
    if (signedIn) await page.setExtraHTTPHeaders({ cookie: HINT_COOKIE });
    const missing: string[] = [];
    page.on("console", (message) => {
      if (/MISSING_MESSAGE|Could not resolve/.test(message.text())) missing.push(message.text());
    });

    await page.goto(path);
    await page.waitForLoadState("load");

    await expect(page.locator("body")).toContainText(/\p{L}{3}/u);
    expect(await page.locator("body").innerText()).not.toMatch(SHOWN_KEY);
    expect(missing).toEqual([]);
  });
}

test("pageMessages_areSentWhereTheyAreRead_andNowhereElse @production", async ({ request }) => {
  const sent = async (path: string, namespace: string) =>
    new RegExp(`${namespace}\\\\?":\\{`).test(await (await request.get(path)).text());

  expect(await sent("/list-with-us", "OwnerIntake")).toBe(true);
  for (const path of ["/", "/login", "/khong-co-trang-nay"]) expect(await sent(path, "OwnerIntake"), path).toBe(false);
  for (const path of ["/login", "/list-with-us", "/khong-co-trang-nay"]) {
    expect(await sent(path, "Home"), path).toBe(false);
  }
  expect(await sent("/login", "ListingDetail")).toBe(false);
});
