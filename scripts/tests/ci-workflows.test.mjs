// The supply chain points of the workflows (SV-282): every action is pinned to a full commit, with its version beside
// it, and no checkout leaves the job's token in .git/config, where npm ci and the build could read it. No install
// script of a dependency runs in CI, and a new one in the lockfile turns this file red (SV-027).
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const WORKFLOWS = join(ROOT, ".github", "workflows");

const workflows = readdirSync(WORKFLOWS)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(WORKFLOWS, name), "utf8").replace(/\r\n/g, "\n") }));

/** Each `uses:` step of each workflow, with the text up to the next step. */
const uses = workflows.flatMap(({ name, text }) =>
  text
    .split(/^\s*- (?=[a-z-]+:)/m)
    .filter((step) => /^\s*uses:/m.test(step))
    .map((step) => ({ name, step, action: /^\s*uses:\s*(.+)$/m.exec(step)[1] })),
);

test("every action is pinned to a commit and names its version", () => {
  assert.ok(uses.length >= 8, `only ${uses.length} actions found: the reading of the workflows is broken`);
  const loose = uses.filter(({ action }) => !/^[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(action));
  assert.deepEqual(loose.map(({ name, action }) => `${name}: ${action}`), []);
});

test("one action has one commit in all the workflows", () => {
  const commits = new Map();
  for (const { action } of uses) {
    const [id, commit] = action.split("@");
    commits.set(id, new Set([...(commits.get(id) ?? []), commit]));
  }
  assert.deepEqual([...commits].filter(([, found]) => found.size > 1).map(([id]) => id), []);
});

test("no checkout keeps the token of the job", () => {
  const checkouts = uses.filter(({ action }) => action.startsWith("actions/checkout@"));
  assert.ok(checkouts.length >= 5, `only ${checkouts.length} checkouts found`);
  const keeping = checkouts.filter(({ step }) => !/^\s*persist-credentials: false$/m.test(step));
  assert.deepEqual(keeping.map(({ name, step }) => `${name}: ${step}`), []);
});

// npm run and npm test start this project's own scripts. Every other npm command may install packages, so only one
// form of it is allowed. A dependency that really needs its script gets a step `npm rebuild <package>`, named here.
test("CI installs packages without their install scripts", () => {
  const commands = workflows.flatMap(({ name, text }) =>
    text
      .replace(/^\s*#.*$/gm, "")
      .match(/(?<![\w./-])npm [^\n&|;]*/g)
      ?.map((command) => ({ name, command: command.trim() })) ?? [],
  );
  const installs = commands.filter(({ command }) => !/^npm (run|test)\b/.test(command));
  assert.ok(installs.length >= 3, `only ${installs.length} installs found: the reading of the workflows is broken`);
  const loose = installs.filter(({ command }) => command !== "npm ci --ignore-scripts");
  assert.deepEqual(loose.map(({ name, command }) => `${name}: ${command}`), []);
});

// What each script does (read 2026-12-23): @parcel/watcher compiles only with npm_config_build_from_source;
// @swc/core and unrs-resolver download a replacement only when the binary of the platform, an optional dependency in
// the lockfile, is missing or does not load; fsevents is for macOS and ships its binary. None is needed. CI skips them, but a
// developer's npm ci and the Vercel build still run them: read a new script before adding its package here.
const REVIEWED_SCRIPTS = ["@parcel/watcher", "@swc/core", "fsevents", "unrs-resolver"];

const locked = Object.entries(JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")).packages).filter(
  ([path]) => path !== "",
);

test("only the reviewed dependencies have an install script", () => {
  const names = locked
    .filter(([, entry]) => entry.hasInstallScript)
    .map(([path, entry]) => entry.name ?? path.split("node_modules/").at(-1));
  assert.deepEqual([...new Set(names)].sort(), REVIEWED_SCRIPTS);
});

// npm also runs the `prepare` script of a git or folder dependency, and the lockfile does not mark that one.
test("every dependency comes from the npm registry", () => {
  const elsewhere = locked.filter(([, entry]) => !entry.resolved?.startsWith("https://registry.npmjs.org/"));
  assert.deepEqual(elsewhere.map(([path]) => path), []);
});
