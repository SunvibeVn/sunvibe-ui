// The evidence of an E2E run names the versions it tested (SV-284): the UI commit, the server checkout, uncommitted
// changes in either, and the counts, in one line to paste into the pull request and in the metadata of the report.
// Run: node --test "scripts/tests/*.test.mjs"
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

function run(extra = {}, args = []) {
  const env = { ...process.env, E2E_SERVER_DIR: server, FIXTURE_JSON: join(temp, "report.json"), ...extra };
  for (const name of Object.keys(env)) if (/^(E2E_|PLAYWRIGHT_|NODE_TEST_CONTEXT)/.test(name) && name !== "E2E_SERVER_DIR" && !(name in extra)) delete env[name];
  const result = spawnSync(process.execPath, [CLI, "test", "-c", CONFIG, ...args], { cwd: ROOT, env, encoding: "utf8" });
  const line = result.stdout.split(/\r?\n/).filter((text) => text.startsWith("E2E evidence: "));
  assert.equal(line.length, 1, result.stdout + result.stderr);
  return { status: result.status, line: line[0], metadata: JSON.parse(readFileSync(join(temp, "report.json"), "utf8")).config.metadata };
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
  const { status, line, metadata } = run();
  const ui = git(ROOT, "rev-parse", "HEAD");
  assert.equal(status, 0);
  assert.match(line, new RegExp(`UI ${ui}\\b`));
  assert.match(line, new RegExp(`server checkout ${head} \\(clean\\)`));
  assert.match(line, /playwright test -c .*playwright\.config\.ts/);
  assert.match(line, /2 passed, 0 failed, 0 flaky, 1 skipped/);
  assert.equal(metadata.ui.commit, ui);
  assert.equal(metadata.server.commit, head);
});

test("a filtered run shows its filter, and a failed one its failures", () => {
  assert.match(run({}, ["--grep", "passes"]).line, /--grep passes .*1 passed, 0 failed, 0 flaky, 0 skipped/);
  const failed = run({ FIXTURE_FAILS: "1" });
  assert.equal(failed.status, 1);
  assert.match(failed.line, /1 passed, 1 failed, 0 flaky, 1 skipped/);
});

test("uncommitted changes are named: the commit alone is not what was tested", () => {
  writeFileSync(join(server, "App.java"), "class App { int x; }\n");
  try {
    assert.match(run().line, new RegExp(`server checkout ${head} \\(uncommitted: App\\.java\\)`));
  } finally {
    git(server, "checkout", "-q", "--", "App.java");
  }
});

test("no server checkout, and a production build that needs none, are said as such", () => {
  assert.match(run({ E2E_SERVER_DIR: join(temp, "none") }).line, /server checkout unknown: set E2E_SERVER_DIR/);
  assert.match(run({ E2E_SERVER: "production" }).line, /no API \(production build\)/);
});
