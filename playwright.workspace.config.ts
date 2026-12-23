import { defineConfig, devices } from "@playwright/test";

import { API_URL } from "./e2e/support/api";
import { runMetadata, SIGNED_IN_REPORTERS } from "./e2e/support/run-versions";

const BASE_URL = "http://localhost:3000";

/**
 * E2E specs of the staff workspace (acquisition-owner-lead-queue-ui spec 5.8). Run with `npm run e2e:workspace`; they
 * need the local API on API_URL (dev profile), both E2E seeds loaded again just before the run (the specs change the
 * fixture leads and a territory) and the four E2E passwords exported (see e2e/workspace/support/staff.ts).
 *
 * One project per spec file, in the order the fixtures need: access, sale, leader, admin, survey, survey-checklist,
 * survey-media, survey-checklist-review, inventory-intake, requalification.
 * Each project depends on the one before it, so Playwright runs them in that order whatever the file names
 * (admin.spec.ts sorts first) and skips the later ones when an earlier one fails (they would start on fixture data the earlier spec did not leave).
 */
export default defineConfig({
  testDir: "./e2e/workspace",
  fullyParallel: false,
  // Login 10/min, refresh 30/min per IP: one worker, never more (the limits are not raised for tests).
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: SIGNED_IN_REPORTERS,
  metadata: runMetadata(BASE_URL),
  use: {
    baseURL: BASE_URL,
    locale: "vi-VN",
    // A trace records request headers, and the Bearer token must never land in a file.
    trace: "off",
  },
  projects: [
    { name: "access", testMatch: "access.spec.ts", use: { ...devices["Desktop Chrome"] } },
    { name: "sale", testMatch: "sale.spec.ts", dependencies: ["access"], use: { ...devices["Desktop Chrome"] } },
    { name: "leader", testMatch: "leader.spec.ts", dependencies: ["sale"], use: { ...devices["Desktop Chrome"] } },
    { name: "admin", testMatch: "admin.spec.ts", dependencies: ["leader"], use: { ...devices["Desktop Chrome"] } },
    { name: "survey", testMatch: "survey.spec.ts", dependencies: ["admin"], use: { ...devices["Desktop Chrome"] } },
    {
      name: "survey-checklist",
      testMatch: "survey-checklist.spec.ts",
      dependencies: ["survey"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // survey-media spec 6.4: no photo may land in a trace, video, screenshot or report.
      name: "survey-media",
      testMatch: "survey-media.spec.ts",
      dependencies: ["survey-checklist"],
      use: { ...devices["Desktop Chrome"], trace: "off", video: "off", screenshot: "off" },
    },
    {
      // Photos on screen as in survey-media: none may land in a trace, video, screenshot or report.
      name: "survey-checklist-review",
      testMatch: "survey-checklist-review.spec.ts",
      dependencies: ["survey-media"],
      use: { ...devices["Desktop Chrome"], trace: "off", video: "off", screenshot: "off" },
    },
    {
      // From L15's QUALIFIED end state, while it still holds its PASSED. The code, the phrase and the password are on
      // screen: none may land in a trace, video, screenshot or report.
      name: "inventory-intake",
      testMatch: "inventory-intake.spec.ts",
      dependencies: ["survey-checklist-review"],
      use: { ...devices["Desktop Chrome"], trace: "off", video: "off", screenshot: "off" },
    },
    {
      // From L15's QUALIFIED end state. Photos on screen as in survey-media.
      name: "requalification",
      testMatch: "requalification.spec.ts",
      dependencies: ["inventory-intake"],
      use: { ...devices["Desktop Chrome"], trace: "off", video: "off", screenshot: "off" },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Set here, never through a .env file: the browser calls the API directly.
    env: {
      NEXT_PUBLIC_API_URL: API_URL,
    },
  },
});
