import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { JSONReport, JSONReportTestResult } from "@playwright/test/reporter";

import { runInside } from "./support/run-inside";

// What a failed test of the workspace suite leaves in its log (SV-532): facts about the page, and nothing a person could be
// known by. The failures are made in a run of its own. It needs no app and no API; it has the tag @production only
// because that is the run CI has a browser in. React's part is in src/e2e-page-facts.test.tsx.

const FOLDER = path.join(__dirname, "fixtures", "failed-page-report");
const PREFIX = "[after the failure] ";
const HOLD_SECONDS = 3;

const N = String.raw`\d+(?:\.\d+)?`;
const ASKED = `(?:answered in ${N} s|gave no answer in ${N} s)`;
const SCRIPT = String.raw`[a-z-]+ (?:without a name|[\w$.]+) ${N} s`;
/** Every line a report may have. A new fact needs a new line here. */
const SHAPES = [
  `browser ${ASKED}, then ${ASKED}; processor time in ${N} s: (?:not known|(?:(?:browser|renderer|GPU|other) ${N} s(?:, )?)+); this process was late by \\d+ ms`,
  `page 1 of 1, /workspace/owner-leads/\\?: answered in ${N} s`,
  `  page: visible, complete, ${N} s old, 1 main, streamed content: 0 awaited, 0 not placed`,
  "  the page was never held for long",
  `  the page was held for ${N} s, until ${N} s ago; scripts: (?:not known|${SCRIPT}(?:, ${SCRIPT})*)`,
  `  \\d+ finished requests(?:, the last ended ${N} s ago)?`,
  "  no loading mark on the page now",
  "  mark 1 of 1: div role=status aria-busy, class space-y-3 text-sm \\?",
  "    on screen: display block, visibility visible, opacity 1, box \\d+ \\d+ \\d+ \\d+",
  "    parents: main\\.mx-auto\\.max-w-5xl < body\\.font-sans",
  "    React: this element is in no React tree",
].map((shape) => new RegExp(`^${shape}$`));

const resultsByTitle = ({ suites }: JSONReport): Record<string, JSONReportTestResult> =>
  Object.fromEntries(suites.flatMap(({ specs }) => specs.map(({ title, tests }) => [title, tests[0]!.results[0]!])));
const textOf = (entries: JSONReportTestResult["stdout"]): string => entries.map((entry) => ("text" in entry ? entry.text : "not text")).join("");

test("a failed test leaves the facts of its page and none of its content behind @production", async ({}, testInfo) => {
  // Browsers of its own start inside; that takes seconds on a busy machine.
  test.setTimeout(60_000);
  const made = [`Ten-${randomUUID()}`, "0901234567", `SV-${randomUUID().slice(0, 8)}`, `token-${randomUUID()}`];
  const output = testInfo.outputPath("run");

  const { code } = await runInside(FOLDER, { REPORT_PRIVATE: made.join("|"), REPORT_OUTPUT_DIR: output });

  expect(code, "the exit code of the run inside").toBe(1);
  const { "passes with a mark on screen": passed, "a mark that stays": stays, "a held page": held } = resultsByTitle(
    JSON.parse(readFileSync(`${output}.json`, "utf8")) as JSONReport,
  );
  // The green test wrote nothing at all.
  expect([passed?.status, passed?.stdout, passed?.stderr, passed?.attachments]).toEqual(["passed", [], [], []]);

  const linesOf = (result: JSONReportTestResult | undefined): string[] => {
    expect(result?.status).toBe("failed");
    // Only the failure of the test itself, and only the file Playwright writes for one (its list names that file twice).
    expect(result?.errors, "the errors").toHaveLength(1);
    expect(result?.stderr, "stderr").toEqual([]);
    expect([...new Set(result?.attachments.map(({ name }) => name))], "the files").toEqual(["error-context"]);
    const lines = textOf(result?.stdout ?? []).trimEnd().split("\n");
    expect(lines.filter((line) => !line.startsWith(PREFIX)), "lines without the prefix").toEqual([]);
    const facts = lines.map((line) => line.slice(PREFIX.length));
    expect(facts.filter((line) => !SHAPES.some((shape) => shape.test(line))), "lines of another shape").toEqual([]);
    for (const value of made) expect(facts.filter((line) => line.includes(value)), "lines with a made-up value").toEqual([]);
    return facts;
  };

  const staysLines = linesOf(stays);
  expect(staysLines).toContain("  mark 1 of 1: div role=status aria-busy, class space-y-3 text-sm ?");
  expect(staysLines.filter((line) => line.includes("hold "))).toEqual([]);

  // The held page had lost its mark before the test ended, though the error of the test still counts it.
  const heldLines = linesOf(held);
  expect(heldLines).toContain("  no loading mark on the page now");
  const hold = heldLines.map((line) => line.match(/the page was held for ([\d.]+) s, .*\bhold ([\d.]+) s/)).find(Boolean);
  expect(Number(hold?.[1]), "how long the page was held").toBeGreaterThanOrEqual(HOLD_SECONDS);
  expect(Number(hold?.[2]), "how long the function `hold` ran").toBeGreaterThanOrEqual(HOLD_SECONDS);
});
