import { defineConfig, devices } from "@playwright/test";

import { RUN_REPORTERS, runMetadata } from "./e2e/support/run-versions";

const BASE_URL = "http://localhost:3000";

/** The specs tagged @production against a build (E2E_SERVER=production npm run e2e -- --grep @production): see their file. */
const productionServer = process.env.E2E_SERVER === "production";

/** E2E specs for the browser flows (C-FE-3). They need the local API on API_URL (dev profile). */
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["zz-trial.spec.ts", "page-messages.spec.ts"],
  // The staff workspace specs run only through playwright.workspace.config.ts (npm run e2e:workspace), and the phone
  // specs only through playwright.phone.config.ts and playwright.legacy.config.ts (npm run e2e:phone, e2e:legacy).
  testIgnore: ["workspace/**", "phone/**"],
  // A spec tagged @build-only checks what only a build does (a prerendered shell): left out of a run on `next dev`, so it
  // is neither run nor counted as a skip there.
  grepInvert: productionServer ? undefined : /@build-only/,
  fullyParallel: false,
  // The specs send real POSTs; stay well under the API rate limit (10 per window).
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: RUN_REPORTERS,
  metadata: runMetadata(BASE_URL),
  // The CI job uploads the report of a failed run: no commit message, author or diff in it (SV-282). On GitHub Actions
  // Playwright still adds the pull request's title and links, which are public.
  captureGitInfo: { commit: false, diff: false },
  use: {
    baseURL: BASE_URL,
    locale: "vi-VN",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: productionServer ? "npm run build && npm run start" : "npm run dev",
    url: BASE_URL,
    reuseExistingServer: !process.env.CI && !productionServer,
    timeout: productionServer ? 300_000 : 120_000,
    // Set here, never through a .env file: the page is gated and the browser calls the API directly.
    env: {
      NEXT_PUBLIC_OWNER_INTAKE_ENABLED: "true",
      NEXT_PUBLIC_AUTH_PHONE_MODE: "off",
      NEXT_PUBLIC_API_URL: "https://api.smoke.test",
      NEXT_PUBLIC_SITE_URL: "https://www.sunvibe.vn",
      NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED: "true",
      API_BASE_URL: "http://127.0.0.1:9",
    },
  },
});
