// The supply chain points of the workflows (SV-282): every action is pinned to a full commit, with its version beside
// it, and no checkout leaves the job's token in .git/config, where the build and the tests could read it. No install
// script of a dependency runs in CI, and a new one in the lockfile turns this file red (SV-027). Every E2E test that
// only a build can run is in a job, and no job records what its public report must not hold (SV-350).
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

// A dependency that really needs its script gets a step `npm rebuild <package>`, named here. npm run and npm test start
// this project's own scripts, which this test does not follow. --allow-git=none: npm prepares a git dependency by
// running npm install inside it.
const INSTALLS = ["npm ci --ignore-scripts --allow-git=none", "npx playwright install --with-deps chromium"];

test("CI installs packages without their install scripts", () => {
  const commands = workflows.flatMap(({ name, text }) =>
    [...text.replace(/^\s*#.*$/gm, "").matchAll(/(?<![\w.-])(?:(?:p?npm|p?npx|bunx?|corepack) |yarn\b)[^\n&|;]*/g)].map(
      ([command]) => ({ name, command: command.trim() }),
    ),
  );
  const installs = commands.filter(({ command }) => !/^npm (run|test)\b/.test(command));
  assert.ok(installs.length >= 4, `only ${installs.length} installs found: the reading of the workflows is broken`);
  const loose = installs.filter(({ command }) => !INSTALLS.includes(command));
  assert.deepEqual(loose.map(({ name, command }) => `${name}: ${command}`), []);
});

/** Each E2E run of a job: its command and the tag it selects. */
const e2eRuns = workflows.flatMap(({ text }) =>
  [...text.replace(/^\s*#.*$/gm, "").matchAll(/npm run e2e\b.*/g)].map(([command]) => ({
    command,
    grep: new RegExp(/ --grep (\S+)/.exec(command)?.[1] ?? ""),
  })),
);

/** Each spec file of the main suite, with the titles of its tests and groups. */
const specs = readdirSync(join(ROOT, "e2e"))
  .filter((name) => name.endsWith(".spec.ts"))
  .map((name) => {
    const text = readFileSync(join(ROOT, "e2e", name), "utf8");
    return { name, text, titles: [...text.matchAll(/^\s*test(?:\.describe)?\(\s*(["'`])(.*)\1/gm)].map(([, , title]) => title) };
  });

// A run on `next dev` leaves the @build-only tests out without counting a skip, so one that no job runs is never missed.
test("every @build-only E2E test is run by a job", () => {
  const titles = specs.flatMap(({ name, titles }) => titles.filter((title) => title.includes("@build-only")).map((title) => ({ name, title })));
  assert.ok(titles.length >= 8, `only ${titles.length} @build-only titles found: the reading of the specs is broken`);
  const left = titles.filter(({ title }) => !e2eRuns.some(({ grep }) => grep.test(title)));
  assert.deepEqual(left.map(({ name, title }) => `${name}: ${title}`), []);
});

// The report of a failed run is public and holds what the page and the trace hold (.cursor/rules/e2e.mdc). A spec's own
// test.use wins over --trace, so both are read.
test("an E2E run of a job records no trace, and its specs sign nobody in", () => {
  assert.ok(e2eRuns.length >= 3, `only ${e2eRuns.length} E2E runs found: the reading of the workflows is broken`);
  assert.deepEqual(e2eRuns.filter(({ command }) => !/ --grep @\S+ --trace off$/.test(command.trim())), []);
  const run = specs.filter(({ titles }) => titles.some((title) => e2eRuns.some(({ grep }) => grep.test(title))));
  assert.ok(run.length >= 14, `only ${run.length} spec files found: the reading of the specs is broken`);
  const recording = /\btrace:(?!\s*"off")|\b(?:screenshot|video):|\btracing\b|["'][^"']*support\/(?:auth|staff|sign-up)["']/;
  assert.deepEqual(run.filter(({ text }) => recording.test(text)).map(({ name }) => name), []);
  // --trace off wins over the trace of the config, and nothing on the command line over its screenshot or video.
  assert.doesNotMatch(readFileSync(join(ROOT, "playwright.config.ts"), "utf8"), /\b(?:screenshot|video):/);
});

// What each script does (read 2026-12-23): @parcel/watcher compiles only with npm_config_build_from_source. @swc/core
// and unrs-resolver download a replacement only when they cannot use the binary of the platform, an optional dependency
// in the lockfile. fsevents is for macOS and ships its binary. None is needed. CI skips them, but an install elsewhere
// runs them: read the script of a new package or version before writing it here.
const REVIEWED_SCRIPTS = ["@parcel/watcher@2.6.0", "@swc/core@1.16.18", "fsevents@2.3.3", "unrs-resolver@1.12.2"];

/** Each package of the lockfile; an alias has the name of the package it stands for. */
const locked = Object.entries(JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")).packages)
  .filter(([path]) => path !== "")
  .map(([path, entry]) => ({ path, entry, name: entry.name ?? path.split("node_modules/").at(-1) }));

test("only the reviewed dependencies have an install script", () => {
  const found = locked.filter(({ entry }) => entry.hasInstallScript).map(({ name, entry }) => `${name}@${entry.version}`);
  assert.deepEqual([...new Set(found)].sort(), REVIEWED_SCRIPTS);
});

// The lockfile repeats what the publisher declared. npm also compiles a package that only has a binding.gyp, so this
// reads the files: the packages installed on this machine, not those of another platform.
test("no installed package has a script or a native build the lockfile does not show", () => {
  const installed = locked.filter(({ path }) => existsSync(join(ROOT, path, "package.json")));
  assert.ok(installed.length >= 300, `only ${installed.length} installed packages found: run npm ci first`);
  const found = installed.filter(({ path }) => {
    const { scripts = {} } = JSON.parse(readFileSync(join(ROOT, path, "package.json"), "utf8"));
    const script = scripts.preinstall ?? scripts.install ?? scripts.postinstall;
    return script !== undefined || readdirSync(join(ROOT, path)).some((file) => file.toLowerCase() === "binding.gyp");
  });
  const names = found.map(({ name, entry }) => `${name}@${entry.version}`);
  assert.deepEqual(names.filter((name) => !REVIEWED_SCRIPTS.includes(name)), []);
});

// So the name and version above are those of the package npm downloads. A bundled package
// is part of its parent's file and names no source; one that names a source is checked, because npm downloads it.
test("every dependency is the npm registry's package of that name and version", () => {
  const other = locked.filter(({ name, entry }) => {
    const file = `${name.split("/").at(-1)}-${entry.version}.tgz`;
    const expected = `https://registry.npmjs.org/${name}/-/${file}`;
    const bundled = entry.inBundle && entry.resolved === undefined;
    return !bundled && (entry.resolved !== expected || !entry.integrity?.startsWith("sha512-"));
  });
  assert.deepEqual(other.map(({ path }) => path), []);
});
