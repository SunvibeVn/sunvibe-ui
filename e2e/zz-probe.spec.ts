// Throwaway measurement, never merged: does a drawn page go back to its loading line when the server's streamed pieces
// and the dev server's messages arrive at random times? One run on a build, one on `next dev`.
import { type ChildProcess, spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";

import { type Browser, type Page, test } from "@playwright/test";

test.describe.configure({ mode: "serial", timeout: 900_000 });
test.use({ trace: "off" });

const BUDGET_MS = 9 * 60_000;
const TABS = 3;
const ID = "01JG000000000000000000000L";
const AGREEMENT = "01JF000000000000000000000A";
const CODE = "TD-7K3M-Q9TX";

const DETAIL = {
  listingId: ID,
  code: CODE,
  state: "UNPUBLISHED",
  transactionType: "LONG_TERM_RENT",
  unitId: "01JE000000000000000000000U",
  agreementId: AGREEMENT,
  createdAt: "2026-11-20T03:15:00Z",
  dataVersion: 0,
  viewerIsAssignedSale: true,
  openRevisionNo: 3,
  revisions: [
    { revisionNo: 3, status: "DRAFT", createdAt: "2026-11-22T04:00:00Z" },
    { revisionNo: 2, status: "NEEDS_CHANGES", createdAt: "2026-11-21T03:15:00Z" },
  ],
  hasOlderRevisions: false,
};
const LIST = {
  items: [
    {
      listingId: ID,
      code: CODE,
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
const FEATURES = {
  furnishing: null,
  airConditioner: true,
  waterHeater: false,
  fridge: false,
  washingMachine: null,
  kitchen: null,
  balcony: false,
  elevator: false,
  motorbikeParking: false,
  carParking: false,
  internet: false,
  pets: null,
  noSharedLandlord: false,
  flexibleHours: false,
};
/** The answers by the end of their path. */
const ANSWERS: [RegExp, unknown][] = [
  [/\/staff\/listings$/, LIST],
  [new RegExp(`/staff/listings/${ID}$`), DETAIL],
  [
    /\/freshness$/,
    {
      listingId: ID,
      confirmedOn: "2027-03-01",
      reconfirmFrom: "2027-03-11",
      validThrough: "2027-03-15",
      reconfirmationDue: true,
      deadlinePassed: true,
      latest: {
        contactDate: "2027-03-01",
        recordedAt: "2027-03-01T02:10:00Z",
        channel: "CALL",
        outcome: "AVAILABLE",
        termsStillApply: true,
        unitUnchanged: true,
        valid: true,
        note: null,
      },
    },
  ],
  [
    /\/publication$/,
    {
      listingId: ID,
      state: "PUBLISHED",
      dataVersion: 9,
      live: { revisionNo: 2, wentLiveAt: "2026-11-22T03:00:00Z", display: { holds: true, reasons: [], reasonGroups: [] } },
      approved: { revisionNo: 3, termsSource: "IN_EFFECT", display: { holds: false, reasons: ["FRESHNESS"], reasonGroups: [] } },
      viewerMayPutLive: true,
      viewerMayCopy: false,
    },
  ],
  [
    /\/stops$/,
    {
      listingId: ID,
      state: "PUBLISHED",
      dataVersion: 7,
      pause: null,
      takedown: null,
      liveRevisionNo: 1,
      approvedRevisionNo: null,
      viewerMayPause: true,
      viewerMayResume: false,
      viewerMayTakeDown: true,
      viewerMayReinstate: false,
      reinstateNotEligibleReasons: [],
    },
  ],
  [
    /\/archive$/,
    { archived: false, reasonGroup: null, note: null, archivedAt: null, bySystem: null, stateBefore: null, viewerMayArchive: true },
  ],
  [/\/takedown-marks$/, { count: 1, detailsShown: false, marks: [] }],
  [
    /\/terms-sources$/,
    {
      ended: false,
      inEffect: {
        monthlyRent: { amount: 4500000, currency: "VND", unit: "MONTH" },
        deposit: { basis: "MONTHS", months: 2, amount: null, currency: null },
        minimumTermMonths: 6,
        paymentPeriodMonths: 1,
        mandatoryFees: [],
      },
      pending: null,
    },
  ],
  [
    /\/decision$/,
    {
      outcome: "NEEDS_CHANGES",
      decidedAt: "2026-11-22T03:00:00Z",
      checklistVersion: null,
      changeReasons: ["MISSING_INFORMATION"],
      notAcceptedPhotoIds: [],
      rejectionGroup: null,
      note: "Note",
    },
  ],
  [
    /\/revisions\/3$/,
    {
      listingId: ID,
      revisionNo: 3,
      status: "DRAFT",
      createdAt: "2026-11-22T04:00:00Z",
      updatedAt: "2026-11-22T05:00:00Z",
      title: "Title",
      description: null,
      features: FEATURES,
      termsSnapshot: null,
      unitSnapshot: null,
      submittedAt: null,
      dataVersion: 4,
      problems: [{ part: "TITLE", rule: "TOO_SHORT", position: null }],
    },
  ],
  [
    /\/photos$/,
    {
      revisionNo: 3,
      photos: [],
      consent: { interior: true, exterior: false, advertisingAllowed: true },
      limit: 20,
      mayUpload: false,
      intakePaused: false,
      servingEnabled: true,
    },
  ],
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = <T>(values: readonly T[]): T => values[Math.floor(Math.random() * values.length)] as T;

/** How late a piece may arrive, set for each round. */
type Lateness = { pieces: number; messages: number };

/** A proxy that hands on what the server sends in order, each piece at a random time up to `lateness`. */
function lateProxy(port: number, target: number, lateness: Lateness): http.Server {
  const inOrder = (max: () => number) => {
    let due = 0;
    let tail = Promise.resolve();
    return (run: () => void) => {
      due = Math.max(due, Date.now() + Math.random() * max());
      const at = due;
      tail = tail.then(async () => {
        if (at > Date.now()) await sleep(at - Date.now());
        run();
      });
    };
  };
  const server = http.createServer((request, response) => {
    const up = http.request(
      { host: "localhost", port: target, path: request.url, method: request.method, headers: { ...request.headers, "accept-encoding": "identity" } },
      (answer) => {
        const streamed = /text\/(html|x-component)/.test(String(answer.headers["content-type"]));
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        if (!streamed || lateness.pieces === 0) {
          answer.pipe(response);
          return;
        }
        const send = inOrder(() => lateness.pieces);
        answer.on("data", (data: Buffer) => {
          // A stream row ends with a line feed: cut there, so a row can arrive without the next one.
          let from = 0;
          for (let at = data.indexOf(10); at !== -1; at = data.indexOf(10, at + 1)) {
            if (at - from < 400) continue;
            const piece = data.subarray(from, at + 1);
            from = at + 1;
            send(() => void response.write(piece));
          }
          const rest = data.subarray(from);
          if (rest.length > 0) send(() => void response.write(rest));
        });
        answer.on("end", () => send(() => void response.end()));
      },
    );
    up.on("error", () => response.destroy());
    response.on("close", () => up.destroy());
    request.pipe(up);
  });
  server.on("upgrade", (request, socket, head) => {
    const up = net.connect(target, "localhost", () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`];
      for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
      up.write(`${lines.join("\r\n")}\r\n\r\n`);
      up.write(head);
      socket.pipe(up);
    });
    const send = inOrder(() => lateness.messages);
    up.on("data", (data) => send(() => void (socket.writable && socket.write(data))));
    up.on("close", () => socket.destroy());
    up.on("error", () => socket.destroy());
    socket.on("close", () => up.destroy());
    socket.on("error", () => up.destroy());
  });
  server.listen(port);
  return server;
}

function stubApi(port: number): http.Server {
  const server = http.createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const headers = {
      "access-control-allow-origin": request.headers.origin ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": String(request.headers["access-control-request-headers"] ?? "*"),
      "access-control-max-age": "1800",
      "content-type": "application/json",
      "cache-control": "no-store",
    };
    const refresh = path.endsWith("/session/refresh");
    const body = refresh
      ? { accessToken: "a.b.c", expiresIn: 900, tokenType: "Bearer", user: USER }
      : ANSWERS.find(([end]) => end.test(path))?.[1];
    request.resume();
    setTimeout(() => {
      response.writeHead(request.method === "OPTIONS" || body ? 200 : 500, headers);
      response.end(request.method === "OPTIONS" ? "" : JSON.stringify(body ?? { code: "INTERNAL_ERROR" }));
    }, request.method === "OPTIONS" ? 1 : 30 + Math.random() * (refresh ? 60 : /publication|photos|terms/.test(path) ? 450 : 110));
  });
  server.listen(port);
  return server;
}

/** Runs in the page before any script: records boundaries, hides, reads and answers, and can print the live tree. */
function observe() {
  type Hook = { memoizedState: unknown; next: Hook | null; queue: unknown; baseQueue?: unknown };
  type Fiber = {
    tag: number;
    type: unknown;
    lanes: number;
    childLanes: number;
    stateNode: unknown;
    memoizedState: unknown;
    memoizedProps: { mode?: string; name?: string } | null;
    child: Fiber | null;
    sibling: Fiber | null;
    return: Fiber | null;
    alternate: Fiber | null;
  };
  type Root = { current: Fiber } & Record<string, unknown>;
  const w = window as unknown as { __log: string[]; __hits: number; __tree: () => string; __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown };
  w.__log = [];
  w.__hits = 0;
  let live: Root | null = null;
  const say = (text: string) => w.__log.push(`${String(Math.round(performance.now())).padStart(6)} ${text}`);
  const nameOf = (fiber: Fiber): string => {
    const type = fiber.type as { displayName?: string; name?: string } | string | null;
    if (typeof type === "string") return "";
    return type?.displayName ?? type?.name ?? "";
  };
  const pathOf = (fiber: Fiber): string => {
    const names: string[] = [];
    for (let at = fiber.return; at && names.length < 5; at = at.return) if (nameOf(at)) names.push(nameOf(at));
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
      if (known.state === "shown" && state === "fallback") w.__hits += 1;
      say(`${kind} #${known.id} ${known.state || "new"} -> ${state} [${fiber.memoizedProps?.name ?? ""}] in ${pathOf(fiber)}`);
      known.state = state;
    }
  };
  const each = (top: Fiber, visit: (fiber: Fiber, depth: number) => void) => {
    let fiber: Fiber | null = top;
    let depth = 0;
    while (fiber) {
      visit(fiber, depth);
      if (fiber.child) {
        fiber = fiber.child;
        depth += 1;
        continue;
      }
      while (fiber && !fiber.sibling) {
        fiber = fiber.return === top || !fiber.return ? null : fiber.return;
        depth -= 1;
      }
      fiber = fiber ? fiber.sibling : null;
    }
  };
  /** The states of a component in short: kinds, nulls and counters. */
  const states = (fiber: Fiber): string => {
    const parts: string[] = [];
    let hook = fiber.memoizedState as Hook | null;
    for (let count = 0; hook && typeof hook === "object" && "next" in hook && count < 30; count += 1, hook = hook.next) {
      if (!hook.queue) continue;
      const value = hook.memoizedState as { kind?: string; model?: { kind?: string }; body?: { kind?: string } } | null;
      if (value === null) parts.push("null");
      else if (typeof value === "object") parts.push(value.kind ?? value.model?.kind ?? value.body?.kind ?? "{}");
      else parts.push(String(value).slice(0, 12));
      if ((hook.queue as { pending?: unknown }).pending) parts.push("(+pending)");
      if (hook.baseQueue) parts.push("(+skipped)");
    }
    return parts.join(",");
  };
  w.__tree = () => {
    const root = live;
    if (!root) return "no root";
    const keys = ["pendingLanes", "suspendedLanes", "pingedLanes", "expiredLanes", "entangledLanes", "callbackPriority"];
    const lines = [`root ${keys.map((key) => `${key}=${String(root[key])}`).join(" ")} callback=${root.callbackNode ? "set" : "none"}`];
    each(root.current, (fiber, depth) => {
      const pad = " ".repeat(Math.min(depth, 60) / 2);
      const lanes = `lanes=${fiber.lanes}/${fiber.childLanes}`;
      if (fiber.tag === 13) lines.push(`${pad}SUSPENSE ${fiber.memoizedState ? "fallback" : "shown"} ${lanes}`);
      else if (fiber.tag === 22) {
        const visibility = (fiber.stateNode as { _visibility?: number } | null)?._visibility;
        lines.push(`${pad}OFFSCREEN ${fiber.memoizedState ? "hidden" : "visible"} flags=${String(visibility)} ${lanes}`);
      } else if (fiber.tag === 31) lines.push(`${pad}ACTIVITY ${fiber.memoizedProps?.mode ?? ""} ${lanes}`);
      else if (fiber.type === "main" || fiber.type === "h1") {
        lines.push(`${pad}<${String(fiber.type)}> in document=${document.contains(fiber.stateNode as Node)} ${lanes}`);
      } else if ([0, 11, 14, 15].includes(fiber.tag)) {
        const text = states(fiber);
        if (text || fiber.lanes) lines.push(`${pad}${nameOf(fiber)} [${text}] ${lanes}`);
      }
    });
    return lines.join("\n");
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
    onCommitFiberRoot(_id: number, root: Root) {
      live = root;
      try {
        each(root.current, (fiber) => {
          if (fiber.tag === 13) record(fiber, "SUSPENSE", fiber.memoizedState ? "fallback" : "shown");
          if (fiber.tag === 31) record(fiber, "ACTIVITY", fiber.memoizedProps?.mode ?? "visible");
        });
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
      if (hidden !== was && element.tagName !== "SCRIPT") {
        say(`${hidden ? "HIDE" : "SHOW"} <${element.tagName.toLowerCase()}> ${(element.textContent ?? "").slice(0, 40)}`);
      }
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["style"], attributeOldValue: true });
  let shown = "";
  setInterval(() => {
    const main = document.querySelector("main");
    const text = main ? `${main.innerText.replace(/\s+/g, " ").slice(0, 40)} | loading lines ${(main.innerText.match(/^Loading /gm) ?? []).length}` : "(no main)";
    if (text !== shown) say(`MAIN "${text}"`);
    shown = text;
  }, 10);
  const realFetch = window.fetch;
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    const label = request.headers.get("rsc")
      ? `RSC ${path}${request.headers.get("next-hmr-refresh") ? " HMR" : ""}${request.headers.get("next-router-prefetch") ? " prefetch" : ""}`
      : path.includes("/api/v1/")
        ? `READ ${path.split("/").slice(-2).join("/")}`
        : "";
    if (label) say(label);
    const answer = await realFetch(input, init);
    if (label) say(`  answered: ${label}`);
    return answer;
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

type Totals = { rounds: number; stuck: number; suspended: number; printed: number; by: Record<string, [number, number]> };

async function openTab(browser: Browser, base: string, production: boolean): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(observe);
  if (production) await context.route(/\/api\/v1\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "*, authorization, content-type",
    };
    const refresh = path.endsWith("/session/refresh");
    const body = refresh
      ? { accessToken: "a.b.c", expiresIn: 900, tokenType: "Bearer", user: USER }
      : ANSWERS.find(([end]) => end.test(path))?.[1];
    await sleep(20 + Math.random() * (refresh ? 80 : 450));
    await route
      .fulfill({ status: body ? 200 : 500, headers, contentType: "application/json", body: JSON.stringify(body ?? { code: "INTERNAL_ERROR" }) })
      .catch(() => undefined);
  });
  await page.goto(`${base}/`);
  await page.evaluate((secure) => {
    document.cookie = `${secure ? "__Host-" : ""}sv_signed_in=probe; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
  }, production);
  return page;
}

const HEADING = `Listing ${CODE}`;

/** Whether the text comes, and no loading line stays, within the time. */
async function drawnWithin(page: Page, text: string, ms: number): Promise<boolean> {
  return page
    .waitForFunction(
      (wanted) => {
        const main = document.querySelector("main");
        return main !== null && main.innerText.includes(wanted) && !/^Loading /m.test(main.innerText);
      },
      text,
      { timeout: ms, polling: 100 },
    )
    .then(() => true, () => false);
}

async function tab(browser: Browser, port: number, target: number, production: boolean, until: number, label: string, totals: Totals) {
  const lateness: Lateness = { pieces: 0, messages: 0 };
  const proxy = lateProxy(port, target, lateness);
  const base = `http://localhost:${port}`;
  const page = await openTab(browser, base, production);
  const said: string[] = [];
  page.on("pageerror", (error) => said.push(`pageerror ${String(error).slice(0, 200)}`));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") said.push(`${message.type()} ${message.text().slice(0, 200)}`);
  });
  page.on("framenavigated", (frame) => said.push(`navigated ${new URL(frame.url()).pathname}`));
  const cdp = await page.context().newCDPSession(page);
  while (Date.now() < until) {
    totals.rounds += 1;
    const round = totals.rounds;
    lateness.pieces = pick([0, 0, 150]);
    lateness.messages = pick([0, 30, 300, 1500]);
    const slow = pick([1, 1, 4]);
    const flow = pick(["address", "address", "again", "again", "click", "click", "back"]);
    const title = `${label} round ${round} ${flow} pieces<=${lateness.pieces} messages<=${lateness.messages} cpu/${slow}`;
    const by = (totals.by[`messages<=${lateness.messages}`] ??= [0, 0]);
    by[0] += 1;
    said.length = 0;
    const look = async (where: string, drawn: boolean) => {
      const seen = await page.evaluate(() => {
        const w = window as unknown as { __log: string[]; __hits: number; __tree: () => string };
        return { log: w.__log, hits: w.__hits, tree: w.__tree(), text: document.body.innerText.slice(0, 700), at: Math.round(performance.now()) };
      });
      if (seen.hits > 0) totals.suspended += 1;
      if (!drawn) {
        totals.stuck += 1;
        by[1] += 1;
      }
      if ((!drawn || seen.hits > 0) && totals.printed < 7) {
        totals.printed += 1;
        console.log(`\n=== ${title}, ${where}: ${drawn ? "ok" : "NOT DRAWN"} at ${seen.at} ms, drawn boundaries suspended again ${seen.hits}\n${seen.log.join("\n")}\n--- said: ${said.join("\n          ")}\n--- body: ${seen.text}\n--- tree:\n${seen.tree}\n=== end`);
      }
    };
    try {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
      if (flow === "address" || flow === "again") await page.goto(`${base}/workspace/listings/${ID}`, { timeout: 60_000 });
      else {
        await page.goto(`${base}/workspace/listings`, { timeout: 60_000 });
        if (!(await drawnWithin(page, CODE, 13_000))) {
          await look("the list", false);
          continue;
        }
        await page.getByRole("main").getByRole("link", { name: CODE }).first().click({ timeout: 10_000 });
      }
      if (flow === "back") {
        await page.getByRole("heading", { name: HEADING }).waitFor({ timeout: 13_000 }).catch(() => undefined);
        await sleep(Math.random() * 600);
        await page.goBack({ timeout: 30_000 });
        await sleep(Math.random() * 600);
        await page.goForward({ timeout: 30_000 });
      }
      if (flow === "again") {
        // The same address again while the page before still reads.
        await page.getByRole("heading", { name: HEADING }).waitFor({ timeout: 13_000 }).catch(() => undefined);
        await sleep(Math.random() * 500);
        await page.goto(`${base}/workspace/listings/${ID}`, { timeout: 60_000 });
      }
      const drawn = await drawnWithin(page, HEADING, 13_000);
      // Then left alone for a while: a drawn page must stay drawn.
      if (drawn) await sleep(Math.random() * 900);
      await look("the listing", drawn && (await drawnWithin(page, HEADING, 200)));
    } catch (error) {
      console.log(`=== ${title}: failed ${String(error).slice(0, 200)}`);
    }
  }
  await page.context().close();
  proxy.closeAllConnections();
  proxy.close();
}

async function fuzz(browser: Browser, target: number, production: boolean, label: string): Promise<void> {
  const totals: Totals = { rounds: 0, stuck: 0, suspended: 0, printed: 0, by: {} };
  const until = Date.now() + BUDGET_MS;
  await Promise.all(Array.from({ length: TABS }, (_, index) => tab(browser, 3200 + index, target, production, until, label, totals)));
  console.log(`### ${label}: rounds ${totals.rounds}, stuck ${totals.stuck}, with a drawn boundary suspended again ${totals.suspended}; [rounds, not drawn] ${JSON.stringify(totals.by)}`);
}

test("a build, late pieces @listing-build", async ({ browser }) => {
  await fuzz(browser, 3000, true, "build");
});

test("next dev, late pieces and messages @production", async ({ browser }) => {
  let dev: ChildProcess | undefined;
  const api = stubApi(8081);
  try {
    dev = spawn("node_modules/.bin/next", ["dev", "-p", "3100"], {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_ENV: "development", NEXT_PUBLIC_API_URL: "http://localhost:8081", __NEXT_DEV_SERVER: "" },
    });
    dev.stderr?.on("data", (data) => console.log(`[dev] ${String(data).trim().slice(0, 200)}`));
    for (let tries = 0; tries < 120; tries += 1) {
      if (await fetch("http://localhost:3100/login").then((r) => r.ok, () => false)) break;
      await sleep(500);
    }
    await fuzz(browser, 3100, false, "dev");
  } finally {
    if (dev?.pid) process.kill(-dev.pid, "SIGTERM");
    api.closeAllConnections();
    api.close();
  }
});
