import { defineConfig } from "@playwright/test";

/** Run by scripts/tests/e2e-environment.test.mjs only: no browser, no web server, no API. */
export default defineConfig({ testDir: ".", testMatch: "environment.spec.ts", workers: 1, reporter: "json", captureGitInfo: { commit: false, diff: false } });
