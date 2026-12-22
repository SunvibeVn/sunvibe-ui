import { test } from "@playwright/test";

import { API_UNAVAILABLE_REASON, isApiAvailable } from "../../../../e2e/support/api";
import { AUTH_E2E_SKIP_REASON, authE2eReady } from "../../../../e2e/support/auth";
import { isMailpitAvailable, MAILPIT_UNAVAILABLE_REASON } from "../../../../e2e/support/mailpit";
import { isSmsLogAvailable, SMS_LOG_UNAVAILABLE_REASON } from "../../../../e2e/support/sms-log";
import { WORKSPACE_E2E_SKIP_REASON, workspaceE2eReady } from "../../../../e2e/workspace/support/staff";

// The five readiness checks, called as the specs call them. No request leaves this process: fetch answers what the test
// asks for, so a local API that happens to run changes nothing.
const answers = process.env.FIXTURE_SERVICES === "up";
globalThis.fetch = () => (answers ? Promise.resolve(new Response("{}")) : Promise.reject(new Error("refused")));

test("api", async () => test.skip(!(await isApiAvailable()), API_UNAVAILABLE_REASON));
test("auth", async () => test.skip(!(await authE2eReady()), AUTH_E2E_SKIP_REASON));
test("workspace", async () => test.skip(!(await workspaceE2eReady()), WORKSPACE_E2E_SKIP_REASON));
test("mailpit", async () => test.skip(!(await isMailpitAvailable()), MAILPIT_UNAVAILABLE_REASON));
test("sms log", () => test.skip(!isSmsLogAvailable(), SMS_LOG_UNAVAILABLE_REASON));
