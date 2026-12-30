import { type Browser, type Page, test as base } from "@playwright/test";

import { describePage, describeTimes, pathOf, readPageFacts, readPageTimes } from "./page-facts";

// What a browser suite writes to its log when a test has failed (SV-532). The text of a failed assertion shows the page as
// it was when it last answered: a page that stopped answering reads there like a page that went on loading. So this asks
// three layers apart: this process, the browser, and each open page, with the time each answer took. It writes no text of
// a page (page-facts.ts), takes no screenshot and no trace, and does nothing at all when the test passed. Playwright takes
// its own page snapshot for error-context.md after this, so later than without it.
//
// Quote only the lines that start with PREFIX and the `E2E evidence:` line. The rest of the log of a signed-in run holds
// Playwright's own errors, which can show an element with its text: treat it like test-results/.

const PREFIX = "[after the failure]";
/** A held page is waited for this long: only then can it say what held it. */
const PAGE_LIMIT_MS = 30_000;
const BROWSER_LIMIT_MS = 5_000;
const MOST_PAGES = 6;

type Failure = "the page crashed" | "it was closed" | "it moved on" | "an error";
type Timed<T> = { ms: number } & ({ end: "answer"; value: T } | { end: "error"; why: Failure } | { end: "silence" });

/** Never the message itself: it can quote the page. */
function reasonOf(error: unknown): Failure {
  const message = error instanceof Error ? error.message : "";
  if (/crash/i.test(message)) return "the page crashed";
  if (/closed/i.test(message)) return "it was closed";
  return /navigat|context was destroyed/i.test(message) ? "it moved on" : "an error";
}

/** Asks once, and never throws: a late answer or a closed page must not add an error to the failed test. */
async function timed<T>(limitMs: number, ask: () => Promise<T>): Promise<Timed<T>> {
  const start = performance.now();
  const ms = () => performance.now() - start;
  let timer: NodeJS.Timeout | undefined;
  const silence = new Promise<Timed<T>>((resolve) => {
    timer = setTimeout(() => resolve({ ms: ms(), end: "silence" }), limitMs);
  });
  const answer = (async () => ask())().then(
    (value): Timed<T> => ({ ms: ms(), end: "answer", value }),
    (error: unknown): Timed<T> => ({ ms: ms(), end: "error", why: reasonOf(error) }),
  );
  try {
    return await Promise.race([answer, silence]);
  } finally {
    clearTimeout(timer);
  }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const inTime = (asked: Timed<unknown>) =>
  asked.end === "answer"
    ? `answered in ${seconds(asked.ms)}`
    : asked.end === "error"
      ? `could not be asked after ${seconds(asked.ms)}: ${asked.why}`
      : `gave no answer in ${seconds(asked.ms)}`;

type Processor = Map<string, number>;

/** The processor time of the browser's processes, by kind; the browser answers this also while a page is held. */
async function processorTime(browser: Browser): Promise<Processor> {
  const session = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    const sums: Processor = new Map();
    for (const { type, cpuTime } of processInfo) {
      const kind = /^(browser|renderer|GPU)$/.test(type) ? type : "other";
      sums.set(kind, (sums.get(kind) ?? 0) + cpuTime);
    }
    return sums;
  } finally {
    await session.detach();
  }
}

/** A held page that calculates uses about one second a second; one that only waits, or gets no processor, uses none. */
async function browserLine(browser: Browser): Promise<string> {
  const first = await timed(BROWSER_LIMIT_MS, () => processorTime(browser));
  const from = performance.now();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const late = Math.max(0, Math.round(performance.now() - from - 1_000));
  const second = await timed(BROWSER_LIMIT_MS, () => processorTime(browser));
  // One reading alone is the time since the browser started. A process that ended in between takes its time with it.
  const used =
    first.end === "answer" && second.end === "answer"
      ? [...second.value].map(([kind, time]) => `${kind} ${Math.max(0, time - (first.value.get(kind) ?? 0)).toFixed(2)} s`).join(", ")
      : "not known";
  return (
    `browser ${inTime(first)}, then ${inTime(second)}; processor time in ${seconds(performance.now() - from)}: ${used}; ` +
    `this process was late by ${late} ms`
  );
}

async function pageLines(page: Page, index: number, all: number): Promise<string[]> {
  const asked = await timed(PAGE_LIMIT_MS, () => page.evaluate(readPageFacts));
  const answered = `page ${index + 1} of ${all}, ${pathOf(page.url())}: ${inTime(asked)}`;
  if (asked.end !== "answer") return [answered];
  // The two questions share one limit, so that the fixture keeps its own.
  const times = await timed(Math.max(1_000, PAGE_LIMIT_MS - asked.ms), () => page.evaluate(readPageTimes, asked.value.at));
  const held = times.end === "answer" ? describeTimes(times.value) : [`  what held it ${inTime(times)}`];
  return [answered, ...describePage(asked.value), ...held];
}

async function describeOpenPages(browser: Browser): Promise<string[]> {
  const pages = browser.contexts().flatMap((context) => context.pages());
  // Asked together: the browser is measured while a held page is still held.
  const [first, ...rest] = await Promise.all([
    browserLine(browser),
    ...pages.slice(0, MOST_PAGES).map((page, index) => pageLines(page, index, pages.length)),
  ]);
  return [first, ...rest.flat()];
}

/**
 * `test` for a suite whose red runs have to be read later. It reports the pages a spec opened itself and still has open;
 * Playwright closes the one of its own `page` before. A failure in `beforeAll` has no report: no test ran then.
 */
export const test = base.extend<{ failedPageReport: void }>({
  failedPageReport: [
    async ({ browser }, use, testInfo) => {
      await use();
      if (testInfo.status !== "failed" && testInfo.status !== "timedOut") return;
      const lines = await describeOpenPages(browser).catch(() => ["the pages could not be asked"]);
      console.log(lines.map((line) => `${PREFIX} ${line}`).join("\n"));
    },
    { auto: true, box: true, timeout: PAGE_LIMIT_MS + 30_000 },
  ],
});
