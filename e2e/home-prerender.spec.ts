import { expect, test } from "@playwright/test";

// W33 Task G2 (auth-browser-session 4.4): / keeps a prerendered shell, and the parts that read the sign-in hint cookie
// stay inside Suspense, so the first response still carries the right header button. Needs no API.
//
// The @production ones run against a build: E2E_SERVER=production npm run e2e -- --grep @production. A @build-only one holds
// only there (a build prerenders, and has sign-up closed): playwright.config.ts leaves it out of a run on `next dev`. The
// @sign-up-open-build one has a build of its own: see sign-up-closed.spec.ts.

/** The hint cookie (browser-cookies.ts): `__Host-` only on a production build. Its value is never checked on the server. */
const HINT_COOKIE = `${process.env.E2E_SERVER === "production" ? "__Host-" : ""}sv_signed_in=throwaway-generation`;
const LOG_IN = 'aria-label="Log in"';
const ACCOUNT = '<span class="sr-only">Account</span>';

test.use({ trace: "off" });

test("/ is served from its prerendered shell @production @build-only", async ({ request }) => {
  const response = await request.get("/");

  expect(response.status()).toBe(200);
  // Set by Next only for a page with a prerendered shell; a page that turned dynamic loses it.
  expect(response.headers()["x-nextjs-prerender"], "x-nextjs-prerender").toBe("1");
});

test("the first response of / has the header button the hint cookie asks for @production", async ({ request }) => {
  const guest = await (await request.get("/")).text();
  expect(guest, "a visitor without the hint").toContain(LOG_IN);
  expect(guest, "a visitor without the hint").not.toContain(ACCOUNT);

  const signedIn = await (await request.get("/", { headers: { cookie: HINT_COOKIE } })).text();
  expect(signedIn, "a visitor with the hint").toContain(ACCOUNT);
  expect(signedIn, "a visitor with the hint").not.toContain(LOG_IN);
});

// HOME-V9 Task B0 (marketing-landing home V9-19 spec AC-B4): the visitor-only sign-up link of / is decided in the
// first response, from the same hint cookie, across the page rewrite. Needs no API. The build of e2e-production has
// sign-up closed (SV-136), so this one runs on `next dev` and on the build with sign-up open; the next one holds the same
// for the line itself on the closed build.
test("homePrerender_signUpLinkOnlyWithoutHint @sign-up-open-build", async ({ request }) => {
  const SIGN_UP = 'href="/sign-up"';
  const guest = await (await request.get("/")).text();
  expect(guest, "a visitor without the hint").toContain(SIGN_UP);

  const signedIn = await (await request.get("/", { headers: { cookie: HINT_COOKIE } })).text();
  expect(signedIn, "a visitor with the hint").not.toContain(SIGN_UP);
});

test("homePrerender_signUpClosed_accountLineOnlyWithoutHint @production @build-only", async ({ request }) => {
  const ACCOUNT_LINE = /Tìm không gian nhanh hơn: <a [^>]*href="\/login"[^>]*>đăng nhập<\/a><\/p>/;
  const guest = await (await request.get("/")).text();
  expect(guest, "a visitor without the hint").toMatch(ACCOUNT_LINE);

  const signedIn = await (await request.get("/", { headers: { cookie: HINT_COOKIE } })).text();
  expect(signedIn, "a visitor with the hint").not.toMatch(ACCOUNT_LINE);
});
