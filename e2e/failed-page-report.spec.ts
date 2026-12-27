import { randomUUID } from "node:crypto";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { runInside } from "./support/run-inside";

// What a failed test of the workspace suite leaves in its log (SV-532): facts about the page, and nothing a person could be
// known by. The failures are made in a run of its own. It needs no app and no API; it has the tag @production only
// because that is the run CI has a browser in. React's part is in src/e2e-page-facts.test.tsx.

const FOLDER = path.join(__dirname, "fixtures", "failed-page-report");
const PREFIX = "[after the failure] ";

const N = String.raw`\d+(\.\d+)?`;
/** Every line a report may have. A new fact needs a new line here. */
const SHAPES = [
  `browser answered in ${N} s, then answered in ${N} s; processor time in ${N} s: ((browser|renderer|GPU|other) ${N} s(, )?)+; this process was late by \\d+ ms`,
  `page 1 of 1, /workspace/owner-leads/\\?: answered in ${N} s`,
  `  page: visible, complete, ${N} s old, 1 main, streamed content: 0 awaited, 0 not placed; \\d+ requests(, the last ended ${N} s ago)?`,
  "  the page was never held for long",
  `  the page was held for ${N} s, until ${N} s ago; scripts: (none|[a-z-]+ (without a name|\\w+) ${N} s(, [a-z-]+ (without a name|\\w+) ${N} s)*)`,
  "  no loading mark on the page now",
  "  mark 1 of 1: div role=status aria-busy, class space-y-3 text-sm",
  `    on screen: display block, visibility visible, opacity 1, box \\d+ \\d+ \\d+ \\d+`,
  "    parents: main\\.mx-auto\\.max-w-5xl < body\\.font-sans",
  "    React: this element is in no React tree",
].map((shape) => new RegExp(`^${shape}$`));

test("a failed test leaves the facts of its page and none of its content behind @production", async ({}, testInfo) => {
  // Browsers of its own start inside; that takes seconds on a busy machine.
  test.setTimeout(60_000);
  const made = [`Ten-${randomUUID()}`, "0901234567", `SV-${randomUUID().slice(0, 8)}`, `token-${randomUUID()}`];

  const { code, printed } = await runInside(FOLDER, { REPORT_PRIVATE: made.join("|"), REPORT_OUTPUT_DIR: testInfo.outputPath("run") });

  expect(code, "the exit code of the run inside").toBe(1);
  expect(printed, "its result").toMatch(/2 failed[\s\S]*1 passed/);
  const lines = printed.split(/\r?\n/).filter((line) => line.startsWith(PREFIX)).map((line) => line.slice(PREFIX.length));
  // One report per failed test, none for the green one.
  const starts = lines.flatMap((line, index) => (line.startsWith("browser ") ? [index] : []));
  expect(starts, "the reports").toHaveLength(2);
  const [stays, held] = [lines.slice(0, starts[1]), lines.slice(starts[1])];

  expect(lines.filter((line) => !SHAPES.some((shape) => shape.test(line))), "lines of another shape").toEqual([]);
  for (const value of made) expect(lines.filter((line) => line.includes(value)), "lines with a made-up value").toEqual([]);

  expect(stays).toContain("  mark 1 of 1: div role=status aria-busy, class space-y-3 text-sm");
  expect(stays).toContain("  the page was never held for long");
  // The held page had lost its mark before the test ended: Playwright's own error still shows it.
  expect(held).toContain("  no loading mark on the page now");
  expect(held.join("\n")).toMatch(/the page was held for 3\.\d s, until \d\.\d s ago; scripts: [\s\S]*\bhold 3\.\d s/);
});
