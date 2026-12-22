import type { FullConfig, FullResult, Reporter, Suite } from "@playwright/test/reporter";

import { describeVersions, readVersions, type RunVersions } from "./run-versions";

/** Ends every run with one line to paste into the pull request: the command, the versions, the result, the counts (SV-284). */
export default class EvidenceReporter implements Reporter {
  private suite: Suite | undefined;
  private versions: RunVersions | undefined;
  private errorsOutsideTests = 0;

  onBegin(config: FullConfig, suite: Suite): void {
    this.suite = suite;
    // What the config read before the web server started (runMetadata).
    this.versions = config.metadata as RunVersions;
  }

  onError(): void {
    this.errorsOutsideTests += 1;
  }

  onEnd(result: FullResult): void {
    if (!this.versions || process.argv.includes("--list")) return;
    const outcomes = (this.suite?.allTests() ?? []).map((test) => test.outcome());
    const count = (outcome: (typeof outcomes)[number]) => outcomes.filter((item) => item === outcome).length;
    const counts = [`${count("expected")} passed`, `${count("unexpected")} failed`, `${count("flaky")} flaky`, `${count("skipped")} skipped`];
    const errors = this.errorsOutsideTests;
    if (errors > 0) counts.push(`${errors} error${errors === 1 ? "" : "s"} outside the tests`);

    const before = describeVersions(this.versions);
    const now = describeVersions({ ...readVersions(), uiServerReused: this.versions.uiServerReused });
    const moved = now === before ? "" : ` | CHANGED DURING THE RUN, now ${now}`;
    const command = ["playwright", ...process.argv.slice(2)].join(" ");
    // The result of the run, not only of its tests: a run can fail or stop with every finished test green.
    console.log(`\nE2E evidence: ${command} | ${before}${moved} | ${result.status.toUpperCase()}: ${counts.join(", ")}`);
  }

  printsToStdio(): boolean {
    return false;
  }
}
