// Throwaway measurement, never merged: what hides a page that is already drawn, on a build and on `next dev`.
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

import { type BrowserContext, type Page, test } from "@playwright/test";

test.describe.configure({ mode: "serial", timeout: 600_000 });
test.use({ trace: "off" });

const ID = "01JG000000000000000000000L";
const AGREEMENT = "01JF000000000000000000000A";
const PAGE_FILE = "src/app/(workspace)/workspace/listings/[listingId]/page.tsx";
const OTHER_FILE = "src/app/(workspace)/workspace/surveys/page.tsx";

const DETAIL = {
  listingId: ID,
  code: "TD-7K3M-Q9TX",
  state: "UNPUBLISHED",
  transactionType: "LONG_TERM_RENT",
  unitId: "01JE000000000000000000000U",
  agreementId: AGREEMENT,
  createdAt: "2026-11-20T03:15:00Z",
  dataVersion: 0,
  viewerIsAssignedSale: true,
  openRevisionNo: 1,
  revisions: [{ revisionNo: 1, status: "DRAFT", createdAt: "2026-11-20T03:15:00Z" }],
  hasOlderRevisions: false,
};
const LIST = {
  items: [
    {
      listingId: ID,
      code: DETAIL.code,
      state: "PUBLISHED",
      createdAt: "2026-12-17T20:00:00Z",
      visible: true,
      conditionsRead: true,
      reasons: [],
      reasonGroups: [],
      reconfirmationDue: false,
      takedownMarked: false,
      agreementEndDate: "2027-03-31",
    },
  ],
  hasMore: false,
  nextCursor: null,
};

/** Runs in the page before any script: records hides, shows, suspended boundaries and router requests. */
function observe() {
  const w = window as unknown as { __log: string[]; __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown };
  w.__log = [];
  const say = (text: string) => w.__log.push(`${String(Math.round(performance.now())).padStart(6)} ${text}`);
  type Fiber = {
    tag: number;
    type: unknown;
    memoizedState: unknown;
    memoizedProps: { mode?: string; name?: string } | null;
    child: Fiber | null;
    sibling: Fiber | null;
    return: Fiber | null;
    alternate: Fiber | null;
  };
  const nameOf = (fiber: Fiber): string => {
    const type = fiber.type as { displayName?: string; name?: string } | string | null;
    if (typeof type === "string") return "";
    return type?.displayName ?? type?.name ?? "";
  };
  const pathOf = (fiber: Fiber): string => {
    const names: string[] = [];
    for (let at = fiber.return; at && names.length < 7; at = at.return) if (nameOf(at)) names.push(nameOf(at));
    return names.join(" < ");
  };
  const ids = new WeakMap<object, { id: number; state: string }>();
  let next = 1;
  const record = (fiber: Fiber, kind: string, state: string) => {
    let known = ids.get(fiber) ?? (fiber.alternate ? ids.get(fiber.alternate) : undefined);
    if (!known) {
      known = { id: next++, state: "" };
      ids.set(fiber, known);
    }
    if (known.state !== state) {
      say(`${kind} #${known.id} ${known.state || "new"} -> ${state} [${fiber.memoizedProps?.name ?? ""}] in ${pathOf(fiber)}`);
      known.state = state;
    }
  };
  const walk = (top: Fiber) => {
    let fiber: Fiber | null = top;
    while (fiber) {
      if (fiber.tag === 13) record(fiber, "SUSPENSE", fiber.memoizedState ? "fallback" : "shown");
      if (fiber.tag === 31) record(fiber, "ACTIVITY", fiber.memoizedProps?.mode ?? "visible");
      if (fiber.child) {
        fiber = fiber.child;
        continue;
      }
      while (fiber && !fiber.sibling) fiber = fiber.return === top || !fiber.return ? null : fiber.return;
      fiber = fiber ? fiber.sibling : null;
    }
  };
  const renderers = new Map();
  w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers,
    supportsFiber: true,
    checkDCE: () => undefined,
    inject(renderer: unknown) {
      renderers.set(renderers.size + 1, renderer);
      return renderers.size;
    },
    onScheduleFiberRoot: () => undefined,
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
    onCommitFiberRoot(_id: number, root: { current: Fiber }) {
      try {
        walk(root.current);
      } catch (error) {
        say(`walk failed ${String(error)}`);
      }
    },
  };
  new MutationObserver((records) => {
    for (const { target, oldValue } of records) {
      const element = target as HTMLElement;
      const hidden = element.style.display === "none";
      const was = (oldValue ?? "").includes("display: none");
      if (hidden !== was) say(`${hidden ? "HIDE" : "SHOW"} <${element.tagName.toLowerCase()}> ${(element.textContent ?? "").slice(0, 40)}`);
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["style"], attributeOldValue: true });
  let shown = "";
  setInterval(() => {
    const main = document.querySelector("main");
    const text = main ? main.innerText.replace(/\s+/g, " ").slice(0, 60) : "(no main)";
    if (text !== shown) say(`MAIN "${text}"`);
    shown = text;
  }, 20);
  const realFetch = window.fetch;
  window.fetch = (input, init) => {
    const request = new Request(input, init);
    const hmr = request.headers.get("next-hmr-refresh");
    if (request.headers.get("rsc")) {
      say(`RSC ${new URL(request.url).pathname}${hmr ? " HMR" : ""}${request.headers.get("next-router-prefetch") ? " prefetch" : ""}`);
    } else if (/\/listings\/[0-9A-Z]{26}$/.test(request.url)) say("READ listing");
    return realFetch(input, init);
  };
}

const USER = {
  userId: "01JAXXXXXXXXXXXXXXXXXXXXXX",
  fullName: "Probe",
  roles: ["ADMIN", "SALE"],
  emailVerified: true,
  phoneVerified: true,
  requiredAction: null,
  username: null,
};

async function prepare(context: BrowserContext, base: string, production: boolean): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript(observe);
  await context.route(/\/api\/v1\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "*, authorization, content-type",
    };
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
    if (path.endsWith("/session/refresh")) return json({ accessToken: "a.b.c", expiresIn: 900, tokenType: "Bearer", user: USER });
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (path.endsWith("/staff/listings")) return json(LIST);
    if (path.endsWith(`/staff/listings/${ID}`)) return json(DETAIL);
    return json({ code: "INTERNAL_ERROR" }, 500);
  });
  await page.goto(`${base}/`);
  await page.evaluate((secure) => {
    document.cookie = `${secure ? "__Host-" : ""}sv_signed_in=probe; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
  }, production);
  return page;
}

const HEADING = `Listing ${DETAIL.code}`;

async function openListing(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/workspace/listings`);
  await page.getByRole("main").getByRole("link", { name: DETAIL.code }).first().click({ timeout: 90_000 });
  await page.getByRole("heading", { name: HEADING }).waitFor({ timeout: 90_000 });
}

/** What the page ended on; the whole record when it is stuck or `always`. */
async function report(page: Page, title: string, always: boolean): Promise<boolean> {
  const { log, main } = await page.evaluate(() => ({
    log: (window as unknown as { __log: string[] }).__log,
    main: document.querySelector("main")?.innerText.replace(/\s+/g, " ").slice(0, 60),
  }));
  const stuck = (main ?? "").startsWith("Loading the listing");
  if (stuck || always) console.log(`\n=== ${title}: ${stuck ? "STUCK" : "ok"}, main "${main}"\n${log.join("\n")}`);
  else console.log(`=== ${title}: ok, reads ${log.filter((line) => line.includes("READ")).length}`);
  return stuck;
}

const frames: string[] = [];
function watchHmr(page: Page): void {
  page.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => {
      const text = String(payload).slice(0, 160);
      if (!/"type":"(ping|pong|sync|isrManifest|turbopack-connected)"/.test(text)) frames.push(`${new Date().toISOString().slice(14, 23)} ${text}`);
    }),
  );
}
const drain = (title: string) => {
  console.log(`--- dev server messages, ${title}:\n${frames.splice(0).slice(-25).join("\n")}`);
};

async function refreshes(page: Page, base: string, label: string): Promise<void> {
  // The router's own refresh while the page is drawn, its answer held back.
  for (const hold of [0, 400]) {
    await openListing(page, base);
    await page.route(/_rsc=/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, hold));
      await route.continue();
    });
    await page.evaluate(() => (window as unknown as { next: { router: { refresh(): void } } }).next.router.refresh());
    await page.waitForTimeout(2500);
    await page.unroute(/_rsc=/);
    await report(page, `${label} router.refresh, answer held ${hold} ms`, true);
  }
  // Away to the list and Back.
  await openListing(page, base);
  await page.goBack();
  await page.waitForTimeout(800);
  await page.goForward();
  await page.waitForTimeout(2000);
  await report(page, `${label} back and forward`, true);
}

test("a build @production", async ({ context, baseURL }) => {
  const base = baseURL as string;
  const page = await prepare(context, base, true);
  let stuck = 0;
  for (let round = 1; round <= 40; round += 1) {
    await openListing(page, base);
    await page.waitForTimeout(500);
    if (await report(page, `build open ${round}`, round === 1)) stuck += 1;
  }
  console.log(`### build: ${stuck} of 40 stuck`);
  await refreshes(page, base, "build");
});

test("next dev @production", async ({ browser }) => {
  const base = "http://localhost:3100";
  let dev: ChildProcess | undefined;
  const start = async () => {
    dev = spawn("node_modules/.bin/next", ["dev", "-p", "3100"], {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_ENV: "development", NEXT_PUBLIC_API_URL: "http://localhost:8081", __NEXT_DEV_SERVER: "" },
    });
    dev.stderr?.on("data", (data) => console.log(`[dev] ${String(data).trim().slice(0, 300)}`));
    for (let tries = 0; tries < 120; tries += 1) {
      if (await fetch(`${base}/login`).then((r) => r.ok, () => false)) return;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  };
  const stop = async () => {
    if (dev?.pid) process.kill(-dev.pid, "SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 1500));
  };
  try {
    // Cold: each route is compiled by the navigation itself.
    for (let cold = 1; cold <= 4; cold += 1) {
      rmSync(".next/dev", { recursive: true, force: true });
      await start();
      const context = await browser.newContext();
      const page = await prepare(context, base, false);
      watchHmr(page);
      await openListing(page, base);
      await page.waitForTimeout(4000);
      await report(page, `dev cold ${cold}`, true);
      drain(`cold ${cold}`);
      if (cold < 4) {
        await context.close();
        await stop();
        continue;
      }
      let stuck = 0;
      for (let round = 1; round <= 40; round += 1) {
        await openListing(page, base);
        await page.waitForTimeout(500);
        if (await report(page, `dev warm ${round}`, round === 1)) stuck += 1;
      }
      console.log(`### dev warm: ${stuck} of 40 stuck`);
      drain("warm");
      await refreshes(page, base, "dev");
      drain("refresh");

      for (const file of [PAGE_FILE, OTHER_FILE]) {
        await openListing(page, base);
        await page.waitForTimeout(1500);
        const text = readFileSync(file, "utf8");
        writeFileSync(file, `${text}\n// touched\n`);
        await page.waitForTimeout(4000);
        writeFileSync(file, text);
        await page.waitForTimeout(4000);
        await report(page, `dev, ${file} changed while the page is drawn`, true);
        drain(file);
      }
      // Another tab compiles routes nobody opened yet, while this one is drawn.
      await openListing(page, base);
      const other = await context.newPage();
      for (const path of ["/workspace/owner-leads", `/workspace/owner-leads/${ID}`, "/workspace/brokerage-agreements", `/workspace/listings/${ID}/revisions/1/review`]) {
        await other.goto(`${base}${path}`);
        await page.waitForTimeout(1000);
      }
      await report(page, "dev, another tab compiles other routes", true);
      drain("another tab");
      await context.close();
    }
  } finally {
    await stop();
  }
});
