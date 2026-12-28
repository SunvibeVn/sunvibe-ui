import { spawn } from "node:child_process";
import path from "node:path";

const CLI = path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js");

/**
 * Runs the Playwright config of `folder` to its end inside a spec, or stops it after 45 s, and returns its exit code and
 * everything it printed. For a spec about what a failed run writes: the failure has to happen in a run of its own.
 */
export function runInside(folder: string, variables: Record<string, string>): Promise<{ code: number | null; printed: string }> {
  // Without the variables this run's own worker and command line set, and without the seed accounts' ones.
  const inherited = Object.entries(process.env).filter(([name]) => !/^(E2E_|TEST_|PW_|PWDEBUG|PWTEST_|PLAYWRIGHT_(?!BROWSERS_PATH))/.test(name));
  const child = spawn(process.execPath, [CLI, "test", "-c", folder], {
    env: { ...Object.fromEntries(inherited), ...variables } as NodeJS.ProcessEnv,
    windowsHide: true,
    timeout: 45_000,
  });
  let printed = "";
  child.stdout.on("data", (chunk) => (printed += chunk));
  child.stderr.on("data", (chunk) => (printed += chunk));
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, printed }));
  });
}
