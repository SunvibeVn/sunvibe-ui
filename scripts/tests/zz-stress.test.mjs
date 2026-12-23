// Throwaway measurement for SV-443; never merged.
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CLI = join(dirname(createRequire(join(ROOT, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
const SECONDS = Number(process.env.STRESS_SECONDS ?? 45);
const temp = mkdtempSync(join(tmpdir(), "stress-"));

function once(name, output) {
  const env = { ...process.env, FIXTURE_SERVICES: "up", E2E_API_LOG: join(ROOT, "package.json"), FIXTURE_JSON: join(temp, "report.json"), E2E_SERVER_DIR: join(temp, "none") };
  delete env.NODE_TEST_CONTEXT;
  for (const who of ["CUSTOMER", "SALE", "LEADER", "ADMIN"]) env[`E2E_${who}_PASSWORD`] = "x";
  const child = spawn(process.execPath, [CLI, "test", "-c", join(HERE, "fixtures", name, "playwright.config.ts"), ...output], { cwd: ROOT, env });
  let said = "";
  child.stdout.on("data", (chunk) => (said += chunk));
  child.stderr.on("data", (chunk) => (said += chunk));
  return new Promise((done) => child.once("close", (status) => done({ status, said })));
}

async function arm(label, separate) {
  const until = Date.now() + SECONDS * 1000;
  const loop = async (name) => {
    let runs = 0;
    const failures = [];
    while (Date.now() < until) {
      const { status, said } = await once(name, separate ? ["--output", join(temp, name)] : []);
      runs += 1;
      if (status !== 0) failures.push(said);
    }
    return { name, runs, failures };
  };
  for (const { name, runs, failures } of await Promise.all([loop("e2e-environment"), loop("e2e-evidence")])) {
    console.log(`STRESS ${label} ${name}: ${failures.length} of ${runs} runs failed`);
    const kinds = {};
    for (const said of failures) {
      const text = [...said.matchAll(/(?:Error: )?(E[A-Z]{3,}): [^"\n]{0,160}/g)].map((found) => found[0])[0] ?? said.slice(-300);
      kinds[text] = (kinds[text] ?? 0) + 1;
    }
    console.log(`STRESS ${label} ${name} kinds: ${JSON.stringify(kinds, null, 1)}`);
    if (failures[0]) console.log(`STRESS ${label} ${name} first failure:\n${failures[0].slice(-1800)}`);
  }
}

test("stress", async () => {
  for (const round of [1, 2]) {
    await arm(`shared#${round}`, false);
    await arm(`separate#${round}`, true);
  }
});
