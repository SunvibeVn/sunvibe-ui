import { spawnSync } from "node:child_process";
import path from "node:path";

import type { ReporterDescription } from "@playwright/test";

// Which code an E2E run tested (SV-284). The API does not tell its own version, so the server side is the checkout it
// is expected to run from: ../sunvibe-server, or E2E_SERVER_DIR for a worktree. Whoever starts the API from another
// place, or before a later commit, says so with the evidence.

type Checkout = { commit: string; uncommitted: string[] };
export type RunVersions = { ui: Checkout | null; server: Checkout | "not needed" | null };

const UI_DIR = path.resolve(__dirname, "../..");
/** `next dev` writes its block into this file again. */
const TOOL_WRITTEN = new Set(["AGENTS.md"]);

function git(dir: string, ...args: string[]): string | null {
  const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", windowsHide: true });
  return result.status === 0 ? result.stdout.trimEnd() : null;
}

function checkoutAt(dir: string): Checkout | null {
  const commit = git(dir, "rev-parse", "HEAD");
  const status = git(dir, "status", "--porcelain");
  if (commit === null || status === null) return null;
  const files = status.split("\n").filter(Boolean).map((line) => line.slice(3));
  return { commit, uncommitted: files.filter((file) => !TOOL_WRITTEN.has(file)) };
}

export function readRunVersions(): RunVersions {
  return {
    ui: checkoutAt(UI_DIR),
    server:
      process.env.E2E_SERVER === "production"
        ? "not needed"
        : checkoutAt(path.resolve(process.env.E2E_SERVER_DIR ?? path.join(UI_DIR, "../sunvibe-server"))),
  };
}

/** The `metadata` of a config: it lands in the JSON and HTML reports. Playwright loads the config in every worker too. */
export const runMetadata = (): RunVersions | undefined =>
  process.env.TEST_WORKER_INDEX === undefined ? readRunVersions() : undefined;

/** The reporters of the four suites; --reporter on the command line replaces them, the metadata stays. */
export const RUN_REPORTERS: ReporterDescription[] = [
  ...(process.env.CI ? ([["github"], ["html", { open: "never" }]] satisfies ReporterDescription[]) : ([["list"]] satisfies ReporterDescription[])),
  [path.join(__dirname, "evidence-reporter.ts")],
];

const SHOWN_FILES = 5;

function describeCheckout({ commit, uncommitted }: Checkout): string {
  if (uncommitted.length === 0) return `${commit} (clean)`;
  const more = uncommitted.length > SHOWN_FILES ? ` and ${uncommitted.length - SHOWN_FILES} more` : "";
  return `${commit} (uncommitted: ${uncommitted.slice(0, SHOWN_FILES).join(", ")}${more})`;
}

export function describeVersions({ ui, server }: RunVersions): string {
  const uiText = `UI ${ui ? describeCheckout(ui) : "unknown: not a git checkout"}`;
  if (server === "not needed") return `${uiText} | no API (production build)`;
  return `${uiText} | server checkout ${server ? describeCheckout(server) : "unknown: set E2E_SERVER_DIR"}`;
}
