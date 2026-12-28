// The evidence of an E2E run names the versions it tested (SV-284): the UI commit, the server checkout, uncommitted
// changes in either, and the counts, in one line to paste into the pull request and in the metadata of the report.
// Run: node --test "scripts/tests/*.test.mjs"
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CLI = join(dirname(createRequire(join(ROOT, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
const CONFIG = join(HERE, "fixtures", "e2e-evidence", "playwright.config.ts");

let temp;
let server;
let head;

function git(dir, ...args) {
  const result = spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=.none", ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function evidenceEnv(extra) {
  const env = { ...process.env, E2E_SERVER_DIR: server, FIXTURE_JSON: join(temp, "report.json"), ...extra };
  for (const name of Object.keys(env)) if (/^(E2E_|PLAYWRIGHT_|NODE_TEST_CONTEXT)/.test(name) && name !== "E2E_SERVER_DIR" && !(name in extra)) delete env[name];
  return env;
}

/** A run with an output folder of its own: the default is also that of e2e-environment.test.mjs, and Playwright empties it (SV-443). */
const playwright = (...args) => [CLI, "test", "-c", CONFIG, "--output", join(temp, "output"), ...args];

function run(extra = {}, args = []) {
  const result = spawnSync(process.execPath, playwright(...args), { cwd: ROOT, env: evidenceEnv(extra), encoding: "utf8" });
  const line = result.stdout.split(/\r?\n/).filter((text) => text.startsWith("E2E evidence: "));
  // For the message of a failed assertion: an error after the evidence line is not in that line (SV-443).
  const said = `Playwright ended with ${result.status ?? result.signal}:\n${result.stdout}${result.stderr}`;
  assert.equal(line.length, 1, said);
  return { status: result.status, said, line: line[0], metadata: JSON.parse(readFileSync(join(temp, "report.json"), "utf8")).config.metadata };
}

before(() => {
  temp = mkdtempSync(join(tmpdir(), "e2e-evidence-"));
  server = join(temp, "server");
  mkdirSync(server);
  writeFileSync(join(server, "App.java"), "class App {}\n");
  git(server, "init", "-q");
  git(server, "add", "-A");
  git(server, "commit", "-q", "-m", "start");
  head = git(server, "rev-parse", "HEAD");
});
after(() => rmSync(temp, { recursive: true, force: true }));

test("the line names both commits, the command and the counts; the report holds the commits", () => {
  const { status, said, line, metadata } = run();
  const ui = git(ROOT, "rev-parse", "HEAD");
  assert.equal(status, 0, said);
  assert.match(line, new RegExp(`UI ${ui}\\b`));
  assert.match(line, new RegExp(`server checkout ${head} \\(clean\\)`));
  assert.match(line, /playwright test -c .*playwright\.config\.ts/);
  assert.match(line, /\| PASSED: 2 passed, 0 failed, 0 flaky, 1 skipped$/);
  assert.equal(metadata.ui.commit, ui);
  assert.equal(metadata.server.commit, head);
});

test("a filtered run shows its filter, and a failed one its failures", () => {
  assert.match(run({}, ["--grep", "passes"]).line, /--grep passes .*1 passed, 0 failed, 0 flaky, 0 skipped/);
  const failed = run({ FIXTURE_FAILS: "1" });
  assert.equal(failed.status, 1, failed.said);
  assert.match(failed.line, /\| FAILED: 1 passed, 1 failed, 0 flaky, 1 skipped$/);
});

test("a run that failed outside its tests, or ran out of time, does not read as a pass", () => {
  const teardown = run({ FIXTURE_TEARDOWN_FAILS: "1" });
  assert.equal(teardown.status, 1, teardown.said);
  assert.match(teardown.line, /\| FAILED: 2 passed, 0 failed, 0 flaky, 1 skipped, 1 error outside the tests$/);
  const timedOut = run({}, ["--global-timeout=1"]);
  assert.equal(timedOut.status, 1, timedOut.said);
  assert.match(timedOut.line, /\| TIMEDOUT: /);
});

test("a list of the specs is no evidence", () => {
  const result = spawnSync(process.execPath, playwright("--list"), { cwd: ROOT, env: evidenceEnv({}), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stdout.includes("E2E evidence"), result.stdout);
});

test("a UI server that was already running: the line does not claim the commit of this checkout for it", async () => {
  const running = createServer((_request, response) => response.end()).listen(0, "localhost");
  await new Promise((resolve) => running.once("listening", resolve));
  try {
    const env = evidenceEnv({ FIXTURE_UI_URL: `http://localhost:${running.address().port}` });
    // Not spawnSync: it would stop the server above from answering.
    const child = spawn(process.execPath, playwright(), { cwd: ROOT, env });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    await new Promise((resolve) => child.once("close", resolve));
    assert.match(output, /UI server was already running, its code is unknown \(this checkout: [0-9a-f]{40} /);
  } finally {
    running.close();
  }
});

test("uncommitted changes are named: the commit alone is not what was tested", () => {
  writeFileSync(join(server, "App.java"), "class App { int x; }\n");
  try {
    assert.match(run().line, new RegExp(`server checkout ${head} \\(uncommitted: App\\.java\\)`));
  } finally {
    git(server, "checkout", "-q", "--", "App.java");
  }
});

test("a plain folder inside a repository is not a checkout of its own", () => {
  mkdirSync(join(server, "plain"), { recursive: true });
  assert.match(run({ E2E_SERVER_DIR: join(server, "plain") }).line, /server checkout unknown: set E2E_SERVER_DIR/);
});

test("an uncommitted AGENTS.md of the server is named: next dev writes only the one of the UI", () => {
  writeFileSync(join(server, "AGENTS.md"), "x\n");
  try {
    assert.match(run().line, /server checkout [0-9a-f]{40} \(uncommitted: AGENTS\.md\)/);
  } finally {
    rmSync(join(server, "AGENTS.md"));
  }
});

test("a run of the paper path says so, and any other run does not", () => {
  assert.match(run({ E2E_PAPER_PATH: "true" }).line, /\| paper path on \| PASSED: /);
  for (const extra of [{}, { E2E_PAPER_PATH: "false" }, { E2E_PAPER_PATH: "" }]) assert.doesNotMatch(run(extra).line, /paper path/);
});

test("no server checkout, and a production build that needs none, are said as such", () => {
  assert.match(run({ E2E_SERVER_DIR: join(temp, "none") }).line, /server checkout unknown: set E2E_SERVER_DIR/);
  assert.match(run({ E2E_SERVER: "production" }).line, /no API \(production build\)/);
});
