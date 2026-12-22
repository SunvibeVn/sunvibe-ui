import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

// Throwaway (SV-412): sizes of the workspace pages, and every page opened signed in with a mocked API.
const id = "0190aaaa-0000-7000-8000-000000000001";
const id2 = "0190aaaa-0000-7000-8000-000000000002";
const pages = ["/workspace/owner-leads", `/workspace/owner-leads/${id}`, `/workspace/owner-leads/${id}/inventory-intake`, `/workspace/owner-leads/${id}/survey-checklists/${id2}`, "/workspace/surveys", "/workspace/settings/territories", "/workspace/inventory-cases", `/workspace/inventory-cases/${id}`, "/workspace/brokerage-agreements", `/workspace/brokerage-agreements/${id}`, `/workspace/listings/${id}`, `/workspace/listings/${id}/revisions/1/review`, "/workspace/listings/reviews", "/workspace/listings/reconfirmations"];
const kb = (n: number) => (n / 1024).toFixed(1);
const short = (p: string) => p.replaceAll(id, "ID").replaceAll(id2, "ID2");
test.use({ trace: "off" });

test("sizes @production", async ({ request }) => {
  test.setTimeout(120_000);
  const chunk = new Map<string, { raw: number; gz: number; texts: boolean }>();
  for (const path of [...pages, "/", "/login"]) {
    const response = await request.get(path, { headers: { cookie: path === "/login" ? "" : "__Host-sv_signed_in=x" } });
    const html = await response.text();
    const scripts = [...new Set([...html.matchAll(/<script[^>]*\ssrc="([^"]+\.js[^"]*)"/g)].map((m) => m[1]))];
    // Client modules named by the page data are loaded too.
    for (const m of html.matchAll(/\/_next\/static\/chunks\/[\w~.-]+\.js/g)) if (!scripts.some((s) => s.startsWith(m[0]))) scripts.push(m[0]);
    let raw = 0, gz = 0, texts = "";
    for (const src of scripts) {
      if (!chunk.has(src)) {
        const body = await (await request.get(src)).body();
        chunk.set(src, { raw: body.length, gz: gzipSync(body).length, texts: body.includes("Supply Leads") });
      }
      const c = chunk.get(src)!;
      raw += c.raw; gz += c.gz;
      if (c.texts) texts += ` ${kb(c.raw)}/${kb(c.gz)}`;
    }
    const copies = html.split('\\"SaleTerritories\\"').length - 1;
    console.log(`SIZE ${short(path)} | ${response.status()} | html ${kb(Buffer.byteLength(html))} | gz ${kb(gzipSync(html).length)} | js ${scripts.length} files ${kb(raw)} | gz ${kb(gz)} | copies ${copies} | text chunk${texts || " none"}`);
  }
});

for (const mode of ["503", "empty"]) {
  test(`walk ${mode} @production`, async ({ page }) => {
    test.setTimeout(240_000);
    const cors = { "access-control-allow-origin": "http://localhost:3000", "access-control-allow-credentials": "true", "access-control-allow-headers": "*, authorization, content-type, idempotency-key", "access-control-allow-methods": "*" };
    const user = { userId: id2, fullName: "Trial Staff", email: "trial@example.test", emailVerified: true, phoneVerified: true, requiredAction: null, roles: ["ADMIN", "MANAGER", "SALE"] };
    await page.route((url) => url.pathname.startsWith("/api/v1/"), (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (route.request().url().includes("/auth/session/refresh")) return route.fulfill({ status: 200, headers: cors, json: { accessToken: "trial", expiresIn: 900, user } });
      return mode === "503" ? route.fulfill({ status: 503, headers: cors, json: {} }) : route.fulfill({ status: 200, headers: cors, json: { items: [], content: [], page: 0, totalElements: 0, totalPages: 0 } });
    });
    await page.goto("/");
    await page.evaluate(() => { document.cookie = "__Host-sv_signed_in=x; Path=/; SameSite=Lax; Secure"; });
    const missing: string[] = [];
    page.on("console", (m) => { if (m.text().includes("MISSING_MESSAGE")) missing.push(m.text()); });
    for (const path of pages) {
      await page.goto(path);
      await expect(page.locator('div[lang="en"]')).toBeVisible();
      await page.waitForTimeout(1200);
      const text = await page.locator("body").innerText();
      const net = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
        const js = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((r) => r.name.includes(".js"));
        return { html: nav.transferSize, js: js.reduce((s, r) => s + r.transferSize, 0) };
      });
      console.log(`WALK ${mode} ${short(path)} | html ${kb(net.html)} js ${kb(net.js)} over the network | ${JSON.stringify(text.replace(/\s+/g, " ").slice(0, 110))}`);
      expect.soft(text, path).not.toMatch(/\b(?:Session|Workspace|OwnerLeads|SaleTerritories|Surveys|InventoryIntake|BrokerageAgreement|ListingPublish)\.[a-z]\w*/);
      expect.soft(page.url()).toContain("/workspace");
    }
    expect(missing).toEqual([]);
  });
}
