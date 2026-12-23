// Throwaway measurement for SV-404; never merged.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
const vitest = (args) => { const r = spawnSync("npx", ["vitest", "run", "--reporter=json", "--outputFile=out.json", ...args], { encoding: "utf8" }); return { r, report: JSON.parse(readFileSync("out.json", "utf8")) }; };
const D = "src/features/brokerage-agreement/components/";
console.log("MEASURE cpus", cpus().length);
const took = { old: [], form: [] };
for (let i = 0; i < 8; i += 1) for (const which of i % 2 ? ["old", "form"] : ["form", "old"]) {
  const { report } = vitest(["--project", "render", `${D}draft-edit-${which}.test.tsx`]);
  took[which].push(Math.round(report.testResults[0].assertionResults.find((t) => t.title.startsWith("draftEditForm_feeList")).duration));
}
console.log("MEASURE feeList before", took.old.sort((a, b) => a - b).join(" "), "after", took.form.sort((a, b) => a - b).join(" "));
for (const load of [0, 2, 2]) {
  const hogs = Array.from({ length: load * cpus().length }, () => spawn(process.execPath, ["-e", "for(;;);"], { stdio: "ignore" }));
  const { report } = vitest([]);
  hogs.forEach((hog) => hog.kill("SIGKILL"));
  const rows = report.testResults.flatMap((f) => f.assertionResults.map((t, i) => ({ f: f.name.split("/src/")[1], i, n: t.title.slice(0, 80), d: Math.round(t.duration ?? 0), s: t.status })));
  console.log(`MEASURE load ${load}x: ${rows.length} tests, over 5 s: ${rows.filter((r) => r.d > 5000).length}, failed: ${rows.filter((r) => r.s === "failed").length}`);
  for (const r of rows.sort((a, b) => b.d - a.d).slice(0, 45)) console.log(`MEASURE ${load}x ${r.d} #${r.i} ${r.s} ${r.f} ${r.n}`);
  const node = rows.filter((r) => r.f.endsWith(".ts")).slice(0, 8); for (const r of node) console.log(`MEASURE ${load}x node ${r.d} ${r.f} ${r.n}`);
}
