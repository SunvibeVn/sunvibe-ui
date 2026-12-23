import { defineConfig, devices } from "@playwright/test";

/** The run inside e2e/forward-request.spec.ts, which starts it and reads what it wrote. Not a suite: nothing else runs it. */
export default defineConfig({
  testDir: __dirname,
  testMatch: "cut-connection.ts",
  workers: 1,
  timeout: 30_000,
  outputDir: process.env.FORWARD_OUTPUT_DIR,
  reporter: [["list"], ["json", { outputFile: `${process.env.FORWARD_OUTPUT_DIR}.json` }]],
  // As in playwright.config.ts: no commit message, author or diff in the report, only what the run itself writes.
  captureGitInfo: { commit: false, diff: false },
  use: { trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
