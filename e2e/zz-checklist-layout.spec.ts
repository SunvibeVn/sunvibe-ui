import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import { emptyContent, viewOf } from "../src/features/surveys/lib/checklist/fixtures.test-support";
import { fullContent } from "../src/features/surveys/lib/checklist/full-checklist.test-support";
const API_URL = "https://api.example.test";

// A measurement, not a test to keep: the layout of the checklist page on narrow screens with large text. Made-up data.
const VIEWS = { full: viewOf(fullContent()), emptyParts: viewOf(emptyContent("PARTS")), emptyWhole: viewOf(emptyContent("WHOLE")) };
const USER = "01JE2EUSERA0000000000000AA";
const TRIES = [
  "fieldset{min-width:0}",
  "fieldset{min-width:0} select,input,textarea{min-width:0;max-width:100%}",
  "main *{overflow-wrap:anywhere}",
  "fieldset{min-width:0} main *{overflow-wrap:anywhere}",
];

test("checklist layout @production", async ({ page, context, baseURL }) => {
  test.setTimeout(240_000);
  const base = baseURL ?? "";
  let view: unknown = VIEWS.full;
  const unknown = new Set<string>();
  await context.addInitScript(() => {
    document.cookie = "__Host-sv_signed_in=gen-1; path=/; secure";
  });
  await context.addCookies([{ name: "__Host-sv_signed_in", value: "gen-1", url: base.replace("http:", "https:"), secure: true }]);
  await context.route(`${API_URL}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": request.headers()["access-control-request-headers"] ?? "authorization,content-type",
      "access-control-allow-methods": "GET,POST,PUT,DELETE",
    };
    const json = (status: number, body: unknown) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname.endsWith("/auth/session/refresh"))
      return json(200, { accessToken: "at", expiresIn: 86_400, tokenType: "Bearer", user: { userId: USER, fullName: "Anh Sale", roles: ["SALE"] } });
    if (/survey-checklists\/[^/]+$/.test(pathname)) return json(200, view);
    if (pathname.endsWith("/survey")) return json(200, {});
    if (pathname.includes("wards")) return json(200, [{ code: "20242", name: "Hai Chau", provinceCode: "48", provinceName: "Da Nang" }]);
    unknown.add(`${request.method()} ${pathname}`);
    return json(404, { code: "X" });
  });
  const measure = (css: string | null) =>
    page.evaluate((text) => {
      const sheet = new CSSStyleSheet();
      if (text !== null) sheet.replaceSync(text);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const width = document.documentElement.clientWidth;
      const main = document.querySelector("main") ?? document.body;
      const clipped = (element: Element) => {
        for (let up = element.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true;
        return false;
      };
      const wide = [...main.querySelectorAll("*")].filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 1 && box.right > width + 0.5 && !clipped(element);
      });
      const leaves = wide.filter((element) => ![...element.children].some((child) => wide.includes(child)));
      const tell = (element: Element) => {
        const box = element.getBoundingClientRect();
        const text = (element.textContent ?? "").slice(0, 40);
        return `+${Math.round(box.right - width)} ${element.closest("section[id]")?.id ?? "-"} <${element.tagName.toLowerCase()}> w${Math.round(box.width)} #${(element.id || element.closest("fieldset[id]")?.id || "").slice(-45)} "${text}" .${(element.getAttribute("class") ?? "").slice(0, 90)}`;
      };
      const groups = [...main.querySelectorAll("section[id]")].map((each) => `${each.id}:${each.scrollWidth - each.clientWidth}`).join(" ");
      const result = { over: document.documentElement.scrollWidth - width, groups, count: leaves.length, leaves: [...new Set(leaves.map(tell))].sort((a, b) => parseInt(b.slice(1)) - parseInt(a.slice(1))) };
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
      return result;
    }, css);
  for (const [name, tab] of [["full", "edit"], ["emptyParts", "edit"], ["emptyWhole", "edit"], ["full", "preview"]] as const) {
    view = VIEWS[name];
    for (const [width, percent] of [[320, 200], [320, 100], [375, 200], [390, 100], [768, 100], [1280, 100]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/workspace/owner-leads/${VIEWS.full.leadId}/survey-checklists/${VIEWS.full.id}?tab=${tab}`);
      if (tab === "edit") await expect(page.locator("#cl-group-terms")).toBeVisible({ timeout: 20_000 });
      else await expect(page.getByRole("heading", { name: /Rental terms/ }).first()).toBeVisible({ timeout: 20_000 });
      await page.evaluate(async (size) => {
        document.documentElement.style.fontSize = size;
        await document.fonts.ready;
        await new Promise((done) => setTimeout(done, 300));
      }, `${percent}%`);
      const key = `${name}/${tab}/${width}@${percent}`;
      const found = await measure(null);
      console.log(`== ${key}: page +${found.over}, ${found.count} elements | ${found.groups}`);
      for (const line of found.leaves.slice(0, 22)) console.log(`   ${line}`);
      if (percent === 100) {
        const boxes = await page.evaluate(() => [...(document.querySelector("main") ?? document.body).querySelectorAll("*")].map((element) => {
          const box = element.getBoundingClientRect();
          return `${element.tagName}${[box.x, box.y + scrollY, box.width, box.height].map((each) => Math.round(each * 10) / 10).join()}`;
        }).join("\n"));
        console.log(`   boxes ${boxes.split("\n").length} ${createHash("sha256").update(boxes).digest("hex").slice(0, 16)}`);
      } else if (found.count > 0) {
        for (const css of TRIES) {
          const next = await measure(css);
          console.log(`   try ${css} => page +${next.over}, ${next.count}: ${next.leaves.slice(0, 4).join(" | ")}`);
        }
      }
    }
  }
  console.log(`calls without an answer: ${[...unknown].join(", ")}`);
});
