import { expect, type Locator, type Page, type Request } from "@playwright/test";

import { API_URL, missingApi } from "./api";
import { requireEnvironment } from "./environment";

// Accounts and helpers of the browser-session E2E specs (auth-browser-session spec §10.3). The passwords come from
// the shell only (never a file in the repo); nothing here logs a password or a token.

export type E2eAccount = { email: string; phone: string; password: string | undefined };

/** `TENANT` + `CUSTOMER`, `ACTIVE`, email and phone verified (seeded by sunvibe-server/scripts/dev/seed-e2e-accounts.sql). */
export const CUSTOMER: E2eAccount = {
  email: "e2e.customer@sunvibe.test",
  phone: "0900000101",
  password: process.env.E2E_CUSTOMER_PASSWORD,
};
/** `SALE`, `ACTIVE`, email and phone verified (same seed). */
export const SALE: E2eAccount = {
  email: "e2e.sale@sunvibe.test",
  phone: "0900000102",
  password: process.env.E2E_SALE_PASSWORD,
};

export const AUTH_E2E_SKIP_REASON =
  `The auth E2E specs need the local API at ${API_URL} (dev profile), the accounts from ` +
  "sunvibe-server/scripts/dev/seed-e2e-accounts.sql, and E2E_CUSTOMER_PASSWORD and E2E_SALE_PASSWORD exported " +
  "in the shell that runs npm run e2e (run the seed with psql as in " +
  "docs/features/auth/auth-browser-session/impl/2026-10-17-auth-browser-session-fe-handoff.md §3 E2E prerequisites); " +
  "at least one of them is missing.";

/** `SALE_LEADER`, `ACTIVE`, email and phone verified (same seed; used by the workspace specs only). */
export const LEADER: E2eAccount = {
  email: "e2e.leader@sunvibe.test",
  phone: "0900000103",
  password: process.env.E2E_LEADER_PASSWORD,
};
/** `ADMIN`, `ACTIVE`, email and phone verified (same seed; used by the workspace specs only). */
export const ADMIN: E2eAccount = {
  email: "e2e.admin@sunvibe.test",
  phone: "0900000104",
  password: process.env.E2E_ADMIN_PASSWORD,
};
/** `SALES_MANAGER`, `ACTIVE`, email and phone verified (same seed, with the admin's password; the paper run's second checker). */
export const MANAGER: E2eAccount = {
  email: "e2e.manager@sunvibe.test",
  phone: "0900000106",
  password: process.env.E2E_ADMIN_PASSWORD,
};
/** `CUSTOMER`, phone only: no email (same seed, with the customer's password; used by the phone suites only). */
export const PHONE_ONLY = { phone: "0900000105", password: process.env.E2E_CUSTOMER_PASSWORD };

/** The names of what is missing for the signed-in specs, never a value; the staff workspace needs all four accounts. */
export async function missingAuthEnvironment(options: { workspace?: boolean } = {}): Promise<string[]> {
  const passwords: Record<string, string | undefined> = {
    E2E_CUSTOMER_PASSWORD: CUSTOMER.password,
    E2E_SALE_PASSWORD: SALE.password,
    ...(options.workspace ? { E2E_LEADER_PASSWORD: LEADER.password, E2E_ADMIN_PASSWORD: ADMIN.password } : {}),
  };
  return [...Object.keys(passwords).filter((name) => !passwords[name]), ...(await missingApi())];
}

/** True when the API answers and the customer and sale passwords are set; otherwise it throws, naming what is missing. */
export const authE2eReady = async (): Promise<boolean> =>
  requireEnvironment(await missingAuthEnvironment(), AUTH_E2E_SKIP_REASON);

export const LOGIN_PATH = "/api/v1/auth/login";
export const REFRESH_PATH = "/api/v1/auth/session/refresh";
export const LOGOUT_PATH = "/api/v1/auth/session/logout";
export const ME_PATH = "/api/v1/me";
export const REFRESH_COOKIE = "sv_refresh";

/** English texts of `/account` and `/verify-phone` (src/features/auth/lib/english-session-texts.ts, spec §7). */
export const TEXT = {
  unavailable: "We couldn't reach the server to restore your session. You're still signed in.",
  signOutHere: "Sign out on this device",
  logoutFailed: "You're signed out on this device, but we couldn't end your session on the server.",
  tryAgain: "Try again",
  sessionEnded: "Your session has ended. Please log in again.",
  phoneVerified: "Your phone number is verified. Welcome to 43space!",
} as const;

/** A request to the API at `path` (any query), sent by the page itself; CORS preflights are left out. */
export function isApiRequest(request: Request, method: string, path: string): boolean {
  if (request.method() !== method) return false;
  const url = new URL(request.url());
  return url.origin === API_URL && url.pathname === path;
}

export const isMeRequest = (request: Request) => isApiRequest(request, "GET", ME_PATH);

/** The Bearer token of a request, or "" when it has none. */
export async function bearerOf(request: Request): Promise<string> {
  const header = (await request.allHeaders())["authorization"] ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
}

/** The value of the HttpOnly refresh cookie the request sent, or "" (only for comparisons: never print it). */
export async function refreshCookieOf(request: Request): Promise<string> {
  const cookie = (await request.allHeaders())["cookie"] ?? "";
  for (const part of cookie.split(";")) {
    const entry = part.trim();
    const separator = entry.indexOf("=");
    if (separator > 0 && entry.slice(0, separator).endsWith(REFRESH_COOKIE)) return entry.slice(separator + 1);
  }
  return "";
}

/** True when the request sent the HttpOnly refresh cookie. */
export async function sendsRefreshCookie(request: Request): Promise<boolean> {
  return (await refreshCookieOf(request)) !== "";
}

/** The "Log out" button: shown only on a signed-in `/account`. */
export const logOutButton = (page: Page) => page.getByRole("button", { name: "Log out", exact: true });

/**
 * How long a page may take to move on after a click that sends a request first: longer than the app's own deadline for
 * a call (15 s, `PUBLIC_API_TIMEOUT_MS`), so a slow answer alone does not fail the test (SV-417).
 */
export const MOVE_ON_TIMEOUT_MS = 20_000;
/** The same after a click that sends an email: the app waits up to 30 s for that call (`EMAIL_SEND_TIMEOUT_MS`). */
export const MAIL_SENT_TIMEOUT_MS = 35_000;

/** Waits until the page shows the signed-in `/account`; the failure names the address the page stopped at. */
export async function expectSignedInAccount(page: Page): Promise<void> {
  await expect(page, "the page moves on to /account").toHaveURL(/\/account(\?|$)/, { timeout: MOVE_ON_TIMEOUT_MS });
  await expect(logOutButton(page)).toBeVisible({ timeout: 20_000 });
}

/** The header's "Account" link: shown while the sign-in hint is set (the header reads only the hint). */
export const headerAccountLink = (page: Page) => page.getByRole("banner").getByRole("link", { name: "Account" });

/**
 * The one shared way to type the password of a seed account into its field. The empty `fill` waits until the field takes
 * text and focuses it; the native value setter and a bubbling `input` event then do what typing does.
 */
export async function fillSeedPassword(field: Locator, password: string): Promise<void> {
  await field.fill("");
  await field.evaluate((input, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!(input instanceof HTMLInputElement) || setter === undefined) throw new Error("The password field is not an input");
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, password);
}

/** The option of `submitLoginForm` and `signIn`; without it both behave as the auth specs expect. */
export type LoginFormOptions = {
  /** Waits for the signed-in `/account` after the 200 (default true); false stops at the 200 (the caller checks). */
  expectAccount?: boolean;
};

/**
 * Fills and submits the `/login` form already on screen, then waits for `/account` with the header updated (the
 * server asks nothing of the seeded accounts).
 */
export async function submitLoginForm(page: Page, account: E2eAccount, options: LoginFormOptions = {}): Promise<void> {
  if (!account.password) throw new Error(AUTH_E2E_SKIP_REASON);
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await fillSeedPassword(page.getByLabel("Password", { exact: true }), account.password);
  const login = page.waitForResponse((response) => isApiRequest(response.request(), "POST", LOGIN_PATH));
  await page.getByRole("button", { name: "Log in" }).click();
  // Fail on the answer itself (the body may hold a token: only the status is shown).
  expect((await login).status(), `POST ${LOGIN_PATH} status`).toBe(200);
  if (options.expectAccount === false) return;
  await expectSignedInAccount(page);
  // A sign-in in this tab updates its own header too.
  await expect(headerAccountLink(page)).toBeVisible();
}

/** Signs in through the real `/login` form and waits for `/account`. */
export async function signIn(page: Page, account: E2eAccount, options: LoginFormOptions = {}): Promise<void> {
  if (!account.password) throw new Error(AUTH_E2E_SKIP_REASON);
  await page.goto("/login");
  await submitLoginForm(page, account, options);
}

/** Signs in through the real `/login` form with an address and a password that are not a seeded account's. */
export function signInWith(page: Page, email: string, password: string): Promise<void> {
  return signIn(page, { email, phone: "", password });
}

/**
 * The Bearer token of the app's own next `GET /api/v1/me` (start it before the navigation that loads the page).
 * Only for checks in the test: never log or print it.
 */
export async function captureBearer(page: Page): Promise<string> {
  const request = await page.waitForRequest(isMeRequest, { timeout: 30_000 });
  const token = await bearerOf(request);
  expect(token.length, "GET /api/v1/me carries a Bearer token").toBeGreaterThan(0);
  return token;
}

/** Names of the browser stores of the page that contain `token` (expected: none). */
export function storesHolding(page: Page, token: string): Promise<string[]> {
  return page.evaluate((secret) => {
    const found: string[] = [];
    if (document.cookie.includes(secret)) found.push("document.cookie");
    for (const [name, storage] of [
      ["localStorage", window.localStorage],
      ["sessionStorage", window.sessionStorage],
    ] as const) {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i) ?? "";
        if (key.includes(secret) || (storage.getItem(key) ?? "").includes(secret)) found.push(name);
      }
    }
    return found;
  }, token);
}

/** CORS headers for an answer `page.route` makes up for a call of the app (the app runs on another origin). */
export function corsHeaders(request: Request): Record<string, string> {
  return {
    "access-control-allow-origin": request.headers()["origin"] ?? "http://localhost:3000",
    "access-control-allow-credentials": "true",
    vary: "Origin",
  };
}
