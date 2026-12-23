// Throwaway measurement for SV-443; never merged.
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CLI = join(dirname(createRequire(join(ROOT, "package.json")).resolve("@playwright/test/package.json")), "cli.js");
const SECONDS = Number(process.env.STRESS_SECONDS ?? 60);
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

async function arm(label, { separate = false, sweep = false }) {
  const until = Date.now() + SECONDS * 1000;
  let runs = 0;
  const failures = [];
  const loop = async (_, i) => {
    while (Date.now() < until) {
      const { status, said } = await once("e2e-environment", separate ? ["--output", join(temp, "out" + i)] : []);
      runs += 1;
      if (status !== 0) failures.push(said);
    }
  };
  // What the start of a run does to the folder, much more often.
  const timer = sweep ? setInterval(() => { try { rmSync(join(ROOT, "test-results"), { recursive: true, force: true }); } catch {} }, 1) : undefined;
  await Promise.all(Array.from({ length: sweep ? 2 : 6 }, loop));
  clearInterval(timer);
  console.log(`STRESS ${label}: ${failures.length} of ${runs} runs failed`);
  const kinds = {};
  for (const said of failures) {
    const text = [...said.matchAll(/E[A-Z]{3,}: [^"\n]{0,140}/g)].map((found) => found[0].replace(/[0-9a-f]{8,}/g, "#"))[0] ?? said.slice(-200);
    kinds[text] = (kinds[text] ?? 0) + 1;
  }
  for (const [kind, count] of Object.entries(kinds)) console.log(`STRESS ${label} ${count} x ${kind}`);
  if (failures[0]) console.log(`STRESS ${label} first failure:\n${failures[0].slice(-2500)}`);
}

test("stress", async () => {
  for (const round of [1, 2]) {
    await arm(`shared#${round}`, {});
    await arm(`separate#${round}`, { separate: true });
  }
  await arm("swept", { sweep: true });
});
