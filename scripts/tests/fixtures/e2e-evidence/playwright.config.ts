import { defineConfig } from "@playwright/test";

import { runMetadata } from "../../../../e2e/support/run-versions";

/** Run by scripts/tests/e2e-evidence.test.mjs only: no browser, no web server, no API. */
export default defineConfig({
  testDir: ".",
  testMatch: "evidence.spec.ts",
  workers: 1,
  reporter: [["json", { outputFile: process.env.FIXTURE_JSON }], ["../../../../e2e/support/evidence-reporter.ts"]],
  metadata: runMetadata(process.env.FIXTURE_UI_URL ?? "http://localhost:1"),
  captureGitInfo: { commit: false, diff: false },
});
