import { defineConfig, devices } from "@playwright/test";

/** The run inside e2e/failed-page-report.spec.ts, which starts it and reads what it printed. Not a suite: nothing else runs it. */
export default defineConfig({
  testDir: __dirname,
  testMatch: "failed-pages.ts",
  workers: 1,
  timeout: 30_000,
  outputDir: process.env.REPORT_OUTPUT_DIR,
  reporter: [["list"], ["json", { outputFile: `${process.env.REPORT_OUTPUT_DIR}.json` }]],
  captureGitInfo: { commit: false, diff: false },
  use: { trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
