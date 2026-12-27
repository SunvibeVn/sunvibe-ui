// Breaks production code on purpose, one break at a time, and shows that the named test goes red. Restores the file each time.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const list = JSON.parse(readFileSync(process.argv[2], "utf8"));
const vitest = (args) => spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
let bad = 0;
if (process.argv[3]) {
  const all = vitest(process.argv[3].split(" "));
  console.log("GREEN RUN exit", all.status);
  console.log((all.stdout + all.stderr).split("\n").filter((l) => /✓|×|FAIL|Tests|Test Files|Error:|expected|received|^\s*[-+] /.test(l)).slice(0, 60).join("\n"));
  if (all.status !== 0) process.exit(1);
}
for (const { name, file, from, to, test, spec } of list) {
  const before = readFileSync(file, "utf8");
  if (before.split(from).length !== 2) { console.log(`BREAK ${name}: "${from}" found ${before.split(from).length - 1} times`); bad++; continue; }
  try {
    writeFileSync(file, before.replace(from, () => to));
    const run = vitest([spec, "-t", test]);
    const lines = (run.stdout + run.stderr).split("\n");
    const red = lines.filter((l) => /AssertionError|Error:|^\s*(×|FAIL)/.test(l)).slice(0, 3).map((l) => l.trim().slice(0, 220));
    console.log(`BREAK ${name} -> ${run.status === 0 ? "STILL GREEN" : "red"}\n   ${red.join("\n   ")}\n   ${lines.find((l) => /Tests /.test(l))?.trim()}`);
    if (run.status === 0) bad++;
  } finally { writeFileSync(file, before); }
}
console.log(bad === 0 ? "ALL BREAKS RED" : `${bad} PROBLEMS`);
process.exit(bad === 0 ? 0 : 1);
