import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { type Browser, expect, test } from "@playwright/test";

// Throwaway (SV-026): served sizes, and every page in a browser with the API stubbed. Never merged.
const BASE = "http://localhost:3000";
const HINT = "__Host-sv_signed_in=throwaway-generation";
const ID = "00000000-0000-4000-8000-000000000001";
const catalogue = { vi: load("vi"), en: load("en") };
function load(language: string) {
  return JSON.parse(readFileSync(`src/i18n/messages/${language}.json`, "utf8")) as Record<string, object>;
}
const names = [...new Set([...Object.keys(catalogue.vi), ...Object.keys(catalogue.en)])];
const KEY = new RegExp(`\\b(?:${names.join("|")})\\.[a-z]\\w*`);
const routes = readdirSync("src/app", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith("page.tsx"))
  .map((file) => `/${file.replace(/\/?page\.tsx$/, "").split("/").filter((part) => part && !part.startsWith("(")).join("/")}`)
  .map((route) => route.replace("[slug]", "can-ho-chung-cu-td-2222-2222").replace("[revisionNo]", "1").replace(/\[\w+\]/g, ID))
  .concat("/khong-co-trang-nay", "/workspace/no-such-page", "/properties/sai", "/for-sale/khong-co", "/rentals/khong-co");
const user = { userId: ID, fullName: "Test", roles: ["ADMIN", "SALE", "SALE_LEADER", "SALES_MANAGER", "LISTING_REVIEWER", "OWNER"], phoneVerified: true, emailVerified: true };
const cors = { "access-control-allow-origin": BASE, "access-control-allow-credentials": "true", "access-control-allow-headers": "authorization,content-type,x-correlation-id,x-requested-with,idempotency-key", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE", "content-type": "application/json" };
const kb = (bytes: number) => (bytes / 1024).toFixed(1).padStart(6);

test("trial_sizes @production", async ({ request }) => {
  const lines: string[] = [];
  for (const route of ["/", "/list-with-us", "/trust-policy", "/rentals/long-term", "/khong-co-trang-nay", "/login", "/sign-up", "/forgot-password", "/account", "/account/property-confirmations", "/workspace", "/workspace/owner-leads", `/workspace/owner-leads/${ID}`]) {
    const response = await request.get(route, { headers: /account|workspace/.test(route) ? { cookie: HINT } : {}, maxRedirects: 0 });
    const body = await response.body();
    const text = body.toString().replace(/"\]\)<\/script><script[^>]*>self\.__next_f\.push\(\[1,"/g, "");
    const sent = Object.entries(catalogue).flatMap(([language, all]) => Object.keys(all).filter((name) => text.includes(`\\"${name}\\":${JSON.stringify(JSON.stringify(all[name]).slice(0, 40)).slice(1, -1)}`)).map((name) => `${language}.${name}`));
    lines.push(`SIZE ${response.status()} ${kb(body.length)} ${kb(gzipSync(body).length)} ${route} | ${sent.join(" ") || "none"}`);
  }
  const home = await (await request.get("/")).text();
  const icon = await (await request.get("/icon.png")).body();
  lines.push(`ICON ${/<link rel="icon"[^>]*>/.exec(home)?.[0]} sha256 ${createHash("sha256").update(icon).digest("hex").slice(0, 16)}`);
  console.log(lines.join("\n"));
});

async function visit(browser: Browser, mode: string, route: string, removed?: string) {
  const context = await browser.newContext({ baseURL: BASE });
  const page = await context.newPage();
  const problems = new Set<string>();
  page.on("console", (message) => void (message.text().includes("MISSING_MESSAGE") && problems.add(message.text().slice(0, 160))));
  await context.route((url) => url.hostname === "api.smoke.test", (call) => {
    const request = call.request();
    if (request.method() === "OPTIONS") return call.fulfill({ status: 204, headers: cors });
    if (request.url().includes("/auth/session/refresh")) {
      return call.fulfill(mode === "guest" ? { status: 401, headers: cors, body: "{}" } : { status: 200, headers: cors, body: JSON.stringify({ accessToken: "x", expiresIn: 900, user }) });
    }
    return call.fulfill(mode === "empty" ? { status: 200, headers: cors, body: "{}" } : { status: 500, headers: cors, body: '{"code":"INTERNAL_ERROR","message":"x","errors":[]}' });
  });
  if (removed) {
    await page.route((url) => url.pathname === route, async (call) => {
      const response = await call.fetch();
      await call.fulfill({ response, body: (await response.text()).replaceAll(`${removed}\\":`, `${removed}X\\":`) });
    });
  }
  if (mode !== "guest") {
    await page.goto("/robots.txt");
    await page.evaluate((cookie) => void (document.cookie = `${cookie}; Path=/; Secure; SameSite=Lax`), HINT);
  }
  let status = 0;
  try {
    status = (await page.goto(route, { waitUntil: "load" }))?.status() ?? 0;
    await page.waitForTimeout(1500);
  } catch (error) {
    problems.add(`NAV ${String(error).slice(0, 100)}`);
  }
  const text = await page.locator("body").innerText().catch(() => "");
  const shown = KEY.exec(text);
  if (shown) problems.add(`shown ${shown[0]}`);
  const heading = (await page.locator("h1").first().innerText({ timeout: 500 }).catch(() => text.slice(0, 60))).replace(/\s+/g, " ").slice(0, 60);
  const at = new URL(page.url()).pathname;
  await context.close();
  return { problems: [...problems], line: `${problems.size ? "BAD" : "ok"} ${mode} ${status} ${route}${at === route ? "" : ` -> ${at}`} | ${heading}${problems.size ? ` | ${[...problems].join("; ")}` : ""}` };
}

test("trial_walk @production", async ({ browser }) => {
  test.setTimeout(480_000);
  const jobs = ["error", "empty", "guest"].flatMap((mode) => routes.map((route) => [mode, route] as const));
  const total = jobs.length;
  const results: Awaited<ReturnType<typeof visit>>[] = [];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) results.push(await visit(browser, ...job));
    }),
  );
  console.log(results.map(({ line }) => `WALK ${line}`).sort().join("\n"));
  const controls = [await visit(browser, "error", "/workspace", "Workspace"), await visit(browser, "error", "/list-with-us", "OwnerIntake")];
  console.log(controls.map(({ line }) => `CONTROL ${line}`).join("\n"));
  console.log(`WALKED ${total} visits, ${results.filter(({ problems }) => problems.length).length} with a problem`);
  expect(controls.every(({ problems }) => problems.length > 0), "the walk sees a text that is taken away").toBe(true);
  expect(results.filter(({ problems }) => problems.length).map(({ line }) => line)).toEqual([]);
});
