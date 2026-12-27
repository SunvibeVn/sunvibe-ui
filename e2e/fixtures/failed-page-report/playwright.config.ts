import { defineConfig, devices } from "@playwright/test";

// Without it the JSON report lands beside this file, where git does not ignore it.
const output = process.env.REPORT_OUTPUT_DIR;
if (!output) throw new Error("REPORT_OUTPUT_DIR is missing: run e2e/failed-page-report.spec.ts, which sets it.");

/** The run inside e2e/failed-page-report.spec.ts, which starts it and reads what it printed. Not a suite: nothing else runs it. */
export default defineConfig({
  testDir: __dirname,
  testMatch: "failed-pages.ts",
  workers: 1,
  timeout: 30_000,
  outputDir: output,
  reporter: [["list"], ["json", { outputFile: `${output}.json` }]],
  captureGitInfo: { commit: false, diff: false },
  use: { trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
