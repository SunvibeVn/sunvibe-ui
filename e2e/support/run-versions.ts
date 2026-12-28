import { spawnSync } from "node:child_process";
import path from "node:path";

import type { ReporterDescription } from "@playwright/test";

// Which code an E2E run tested (SV-284). The API does not tell its own version, so the server side is the checkout it
// is expected to run from: ../sunvibe-server, or E2E_SERVER_DIR for a worktree. Whoever starts the API from another
// place, or before a later commit, says so with the evidence. In CI on a pull request the UI commit is the merge commit
// GitHub checks out, not the head of the branch.

type Checkout = { commit: string; uncommitted: string[] };
type Versions = { ui: Checkout | null; server: Checkout | "not needed" | null };
/** `uiServerReused`: a UI server answered before Playwright started one, so it may run the code of another worktree. */
export type RunVersions = Versions & { uiServerReused: boolean };

/**
 * E2E_PAPER_PATH=true: a run of the paper path of an owner, against an API that has it on (property-create paper-owner P8-D12).
 * The same values as sunvibe-server scripts/dev/run-e2e-media-api takes.
 */
export function isPaperPathRun(): boolean {
  const value = process.env.E2E_PAPER_PATH || "false";
  if (value !== "true" && value !== "false") throw new Error("E2E_PAPER_PATH is true or false");
  return value === "true";
}

const UI_DIR = path.resolve(__dirname, "../..");
/** `next dev` writes its block into this file of the UI again. */
const WRITTEN_BY_NEXT = "AGENTS.md";

function git(dir: string, ...args: string[]): string | null {
  const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", windowsHide: true });
  return result.status === 0 ? result.stdout.trimEnd() : null;
}

/** Null for a folder that is not the top of a checkout: git would answer for the repository around it. */
function checkoutAt(dir: string, ignored?: string): Checkout | null {
  if (git(dir, "rev-parse", "--show-prefix") !== "") return null;
  const commit = git(dir, "rev-parse", "HEAD");
  const status = git(dir, "status", "--porcelain");
  if (commit === null || status === null) return null;
  const files = status.split("\n").filter(Boolean).map((line) => line.slice(3));
  return { commit, uncommitted: files.filter((file) => file !== ignored) };
}

export function readVersions(): Versions {
  return {
    ui: checkoutAt(UI_DIR, WRITTEN_BY_NEXT),
    server:
      process.env.E2E_SERVER === "production"
        ? "not needed"
        : checkoutAt(path.resolve(process.env.E2E_SERVER_DIR ?? path.join(UI_DIR, "../sunvibe-server"))),
  };
}

const CONNECT = `const { hostname: host, port } = new URL(process.argv[1]);
require("node:net").connect({ host, port }).setTimeout(2000, () => process.exit(1))
  .on("connect", () => process.exit(0)).on("error", () => process.exit(1));`;

/** Whether something listens at `url`. In a process of its own, because a config cannot wait for an answer. */
const isListening = (url: string): boolean =>
  spawnSync(process.execPath, ["-e", CONNECT, url], { windowsHide: true }).status === 0;

/**
 * The `metadata` of a config, for the JSON and HTML reports and the evidence line. Read while the config loads, before
 * Playwright starts its web server at `baseUrl`; the workers load the config again and leave it out.
 */
export const runMetadata = (baseUrl: string): RunVersions | undefined =>
  process.env.TEST_WORKER_INDEX === undefined ? { ...readVersions(), uiServerReused: isListening(baseUrl) } : undefined;

/** The reporters of a suite; --reporter on the command line replaces them, the metadata stays. */
export const RUN_REPORTERS: ReporterDescription[] = [
  ...(process.env.CI ? ([["github"], ["html", { open: "never" }]] satisfies ReporterDescription[]) : ([["list"]] satisfies ReporterDescription[])),
  [path.join(__dirname, "evidence-reporter.ts")],
];

/**
 * The same without the HTML report, for the suites that work signed in throughout: phone, legacy and workspace. Do not
 * bring it back with --reporter=html or --reporter=blob: both keep Playwright's own errors in full (e2e rule).
 */
export const SIGNED_IN_REPORTERS = RUN_REPORTERS.filter(([name]) => name !== "html");

const SHOWN_FILES = 5;

function describeCheckout({ commit, uncommitted }: Checkout): string {
  if (uncommitted.length === 0) return `${commit} (clean)`;
  const more = uncommitted.length > SHOWN_FILES ? ` and ${uncommitted.length - SHOWN_FILES} more` : "";
  return `${commit} (uncommitted: ${uncommitted.slice(0, SHOWN_FILES).join(", ")}${more})`;
}

export function describeVersions({ ui, server, uiServerReused }: RunVersions): string {
  const checkout = ui ? describeCheckout(ui) : "unknown: not a git checkout";
  const uiText = uiServerReused
    ? `UI server was already running, its code is unknown (this checkout: ${checkout})`
    : `UI ${checkout}`;
  const mode = isPaperPathRun() ? " | paper path on" : "";
  if (server === "not needed") return `${uiText} | no API (production build)${mode}`;
  return `${uiText} | server checkout ${server ? describeCheckout(server) : "unknown: set E2E_SERVER_DIR"}${mode}`;
}
