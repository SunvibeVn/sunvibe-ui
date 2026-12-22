// The supply chain points of the workflows (SV-282): every action is pinned to a full commit, with its version beside
// it, and no checkout leaves the job's token in .git/config, where npm ci and the build could read it.
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".github", "workflows");

/** Each `uses:` step of each workflow, with the text up to the next step. */
const uses = readdirSync(WORKFLOWS)
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) => {
    const text = readFileSync(join(WORKFLOWS, name), "utf8").replace(/\r\n/g, "\n");
    return text
      .split(/^\s*- (?=[a-z-]+:)/m)
      .filter((step) => /^\s*uses:/m.test(step))
      .map((step) => ({ name, step, action: /^\s*uses:\s*(.+)$/m.exec(step)[1] }));
  });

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
