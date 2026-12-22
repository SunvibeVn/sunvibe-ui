import type { FullConfig, Reporter, Suite } from "@playwright/test/reporter";

import { describeVersions, readRunVersions } from "./run-versions";

/** Ends every run with one line to paste into the pull request: the command, the versions and the counts (SV-284). */
export default class EvidenceReporter implements Reporter {
  private suite: Suite | undefined;
  private versions = "";

  onBegin(_config: FullConfig, suite: Suite): void {
    this.suite = suite;
    this.versions = describeVersions(readRunVersions());
  }

  onEnd(): void {
    const outcomes = (this.suite?.allTests() ?? []).map((test) => test.outcome());
    const count = (outcome: (typeof outcomes)[number]) => outcomes.filter((item) => item === outcome).length;
    const counts = `${count("expected")} passed, ${count("unexpected")} failed, ${count("flaky")} flaky, ${count("skipped")} skipped`;
    const now = describeVersions(readRunVersions());
    const moved = now === this.versions ? "" : ` | CHANGED DURING THE RUN, now ${now}`;
    const command = ["playwright", ...process.argv.slice(2)].join(" ");
    console.log(`\nE2E evidence: ${command} | ${this.versions}${moved} | ${counts}`);
  }

  printsToStdio(): boolean {
    return false;
  }
}
