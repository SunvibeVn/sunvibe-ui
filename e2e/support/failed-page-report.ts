import { type Browser, type Page, test as base } from "@playwright/test";

import { describePage, pathOf, readPageFacts } from "./page-facts";

// What a browser suite writes to its log when a test has failed (SV-532). Playwright shows the page as it was when it last
// got an answer: a page that stopped answering looks there like a page that went on loading. So this asks three
// layers apart: this process, the browser, and each open page, with the time each answer took. It writes no text of a
// page (page-facts.ts), takes no screenshot and no trace, and does nothing at all when the test passed.

const PREFIX = "[after the failure]";
/** A held page is waited for this long: only then can it say what held it. */
const PAGE_LIMIT_MS = 30_000;
const BROWSER_LIMIT_MS = 5_000;
const MOST_PAGES = 6;

type Timed<T> = { ms: number; value: T | null; end: "answer" | "error" | "silence" };

/** Asks once, and never throws: a late answer or a closed page must not add an error to the failed test. */
async function timed<T>(limitMs: number, ask: () => Promise<T>): Promise<Timed<T>> {
  const start = performance.now();
  let timer: NodeJS.Timeout | undefined;
  const silence = new Promise<Timed<T>>((resolve) => {
    timer = setTimeout(() => resolve({ ms: performance.now() - start, value: null, end: "silence" }), limitMs);
  });
  const answer = (async () => ask())().then(
    (value): Timed<T> => ({ ms: performance.now() - start, value, end: "answer" }),
    (): Timed<T> => ({ ms: performance.now() - start, value: null, end: "error" }),
  );
  try {
    return await Promise.race([answer, silence]);
  } finally {
    clearTimeout(timer);
  }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const inTime = ({ ms, end }: Timed<unknown>) =>
  end === "answer" ? `answered in ${seconds(ms)}` : end === "error" ? `could not be asked (${seconds(ms)})` : `gave no answer in ${seconds(ms)}`;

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
  const pause = await timed(BROWSER_LIMIT_MS, () => new Promise<void>((resolve) => setTimeout(resolve, 1_000)));
  const second = await timed(BROWSER_LIMIT_MS, () => processorTime(browser));
  const used = [...(second.value ?? [])].map(([kind, time]) => `${kind} ${(time - (first.value?.get(kind) ?? 0)).toFixed(2)} s`);
  return (
    `browser ${inTime(first)}, then ${inTime(second)}; processor time in ${seconds(pause.ms + second.ms)}: ${used.join(", ") || "unknown"}; ` +
    `this process was late by ${Math.max(0, Math.round(pause.ms - 1_000))} ms`
  );
}

async function pageLines(page: Page, index: number, all: number): Promise<string[]> {
  const asked = await timed(PAGE_LIMIT_MS, () => page.evaluate(readPageFacts));
  return [`page ${index + 1} of ${all}, ${pathOf(page.url())}: ${inTime(asked)}`, ...(asked.value === null ? [] : describePage(asked.value))];
}

export async function describeOpenPages(browser: Browser): Promise<string[]> {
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
