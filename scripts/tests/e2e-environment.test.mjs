// A missing environment fails an E2E run (SV-254): the readiness checks of e2e/support used to answer false, the specs
// skipped themselves, and a run that tested nothing ended green. Runs Playwright on fixtures/e2e-environment.
// Run: node --test "scripts/tests/*.test.mjs"
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CLI = join(dirname(createRequire(join(ROOT, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
const PASSWORDS = ["E2E_CUSTOMER_PASSWORD", "E2E_SALE_PASSWORD", "E2E_LEADER_PASSWORD", "E2E_ADMIN_PASSWORD"];
const SECRET = "throwaway-value-of-this-test";

let temp;
before(() => (temp = mkdtempSync(join(tmpdir(), "e2e-environment-"))));
after(() => rmSync(temp, { recursive: true, force: true }));

function run(extra) {
  const env = { ...process.env, ...extra };
  for (const name of Object.keys(env)) if (/^(E2E_|PLAYWRIGHT_|NODE_TEST_CONTEXT)/.test(name) && !(name in extra)) delete env[name];
  const config = join(HERE, "fixtures", "e2e-environment", "playwright.config.ts");
  // An output folder of its own: a run empties it first, and the default, test-results of the repo, is also that of
  // e2e-evidence.test.mjs, which runs at the same time. If the folder goes away while a run writes its .last-run.json, the run
  // exits with 1 after a report that is all green, and the json reporter prints no reason (SV-443).
  const result = spawnSync(process.execPath, [CLI, "test", "-c", config, "--output", join(temp, "output")], { cwd: ROOT, env, encoding: "utf8" });
  // What Playwright said, for the message of a failed assertion: the exit code alone does not say why (SV-443).
  const said = `Playwright ended with ${result.status ?? result.signal}:\n${result.stdout}${result.stderr}`;
  assert.ok(result.stdout.trimStart().startsWith("{"), said);
  const report = JSON.parse(result.stdout);
  const errors = Object.fromEntries(
    report.suites.flatMap((suite) => suite.specs).map((spec) => [spec.title, spec.tests[0].results[0]?.error?.message ?? ""]),
  );
  return { status: result.status, stats: report.stats, errors, output: result.stdout, said };
}

const withPasswords = (names) => Object.fromEntries(names.map((name) => [name, SECRET]));

test("nothing there: every check fails its spec, none is skipped, and the message says what is missing", () => {
  const { status, stats, errors, said } = run({ E2E_API_LOG: join(HERE, "no-such.log") });
  assert.equal(status, 1, said);
  assert.deepEqual([stats.expected, stats.unexpected, stats.skipped], [0, 5, 0], said);
  assert.match(errors.api, /Local API not reachable/);
  assert.match(errors.auth, /Missing: E2E_CUSTOMER_PASSWORD, E2E_SALE_PASSWORD, the API at http:\/\/localhost:8081/);
  assert.match(errors.workspace, /Missing: E2E_CUSTOMER_PASSWORD, E2E_SALE_PASSWORD, E2E_LEADER_PASSWORD, E2E_ADMIN_PASSWORD, the API/);
  assert.match(errors.mailpit, /Mailpit not reachable/);
  assert.match(errors["sms log"], /The API log .*no-such\.log is missing/);
});

test("one password missing: only its name is given, never a value", () => {
  const { errors, output, said } = run({ FIXTURE_SERVICES: "up", ...withPasswords(PASSWORDS.slice(0, 3)) });
  assert.equal(errors.auth, "", said);
  assert.match(errors.workspace, /Missing: E2E_ADMIN_PASSWORD\./);
  assert.ok(!output.includes(SECRET), "a password value is in the report");
});

test("everything there: the checks pass and the specs run", () => {
  const { status, stats, said } = run({ FIXTURE_SERVICES: "up", E2E_API_LOG: join(ROOT, "package.json"), ...withPasswords(PASSWORDS) });
  assert.equal(status, 0, said);
  assert.deepEqual([stats.expected, stats.unexpected, stats.skipped], [5, 0, 0], said);
});
