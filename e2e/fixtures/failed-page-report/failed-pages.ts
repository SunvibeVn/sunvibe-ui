import { type BrowserContext, expect, type Page } from "@playwright/test";

import { test } from "../../support/failed-page-report";

/** Made up by the spec outside: a name, a phone number, a code, a token. */
const [NAME = "", PHONE = "", CODE = "", TOKEN = ""] = (process.env.REPORT_PRIVATE ?? "").split("|");
const HOLD_MS = 3_000;

/** A page with a loading mark and with the made-up values in every place a page has for them. `hold` keeps it from answering. */
const PAGE = `<!doctype html><html><head><title>${NAME}</title></head><body class="font-sans">
<main id="${CODE}" class="mx-auto max-w-5xl"><h1>${NAME}</h1>
<div role="status" aria-busy="true" aria-label="${NAME}" title="${PHONE}" data-code="${CODE}" class="space-y-3 text-sm row-${CODE}">Loading ${NAME} ${PHONE}</div>
<label>${CODE} <input name="${PHONE}" value="${PHONE}"></label></main>
<script>localStorage.setItem("token", "${TOKEN}"); document.cookie = "made=${TOKEN}";
function hold() { document.querySelector("[role=status]").remove(); const end = performance.now() + ${HOLD_MS}; while (performance.now() < end); }</script></body></html>`;

const MARK = '[aria-busy="true"]';

// One page for the file, opened here and not by Playwright's `page`: as in every spec of the workspace suite.
let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  page = await context.newPage();
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
});

test.afterAll(async () => {
  await context.close();
});

test.beforeEach(async () => {
  await page.goto(`http://made-up.test/workspace/owner-leads/${CODE}?phone=${PHONE}#${TOKEN}`);
});

test("passes with a mark on screen", async () => {
  await expect(page.locator(MARK)).toHaveCount(1);
});

// The next two fail on purpose, each as a red run of the workspace suite did or could.
test("a mark that stays", async () => {
  await expect(page.locator(MARK)).toHaveCount(0, { timeout: 500 });
});

test("a held page", async () => {
  // After the first looks of the assertion below, so that they still find the mark.
  await page.evaluate(() => void setTimeout((window as unknown as { hold(): void }).hold, 230));
  await expect(page.locator(MARK)).toHaveCount(0, { timeout: 1_000 });
});
