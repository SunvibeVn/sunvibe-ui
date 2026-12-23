import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { FORWARD_FAILED } from "./support/forward-request";

// What Playwright writes when a request that forwardRequest hands on gets no answer (SV-418): its own error, made to
// happen in a run of its own, so an update of Playwright is checked too. It needs no app and no API. Tagged @production
// only because that is the run CI has a browser in; the server is a throwaway one here and the token is made up.

const FIXTURE = path.join(__dirname, "fixtures", "forward-request");
const CLI = path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js");

/** Runs the fixture to its end, or stops it after 45 s, and returns its exit code and everything it printed. */
function runFixture(variables: Record<string, string>): Promise<{ code: number | null; printed: string }> {
  // Without the variables this run's own worker and command line set, and without the seed accounts' ones.
  const inherited = Object.entries(process.env).filter(([name]) => !/^(E2E_|TEST_|PW_|PWDEBUG|PWTEST_|PLAYWRIGHT_(?!BROWSERS_PATH))/.test(name));
  const child = spawn(process.execPath, [CLI, "test", "-c", FIXTURE], {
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

test("a forwarded request without an answer leaves only the fixed text behind @production", async ({}, testInfo) => {
  // A browser of its own starts inside; that takes seconds on a busy machine.
  test.setTimeout(60_000);
  const token = `made-up-${randomUUID()}`;
  const other = `made-up-${randomUUID()}`;
  const received: unknown[] = [];
  const server = createServer((request, response) => {
    if (request.url !== "/cut") return void response.end("<p>A page</p>");
    received.push([request.headers.authorization, request.headers["x-made-up"]]);
    request.socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const output = testInfo.outputPath("run");
  try {
    const { code, printed } = await runFixture({
      FORWARD_SERVER_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
      FORWARD_TOKEN: token,
      FORWARD_OTHER: other,
      FORWARD_OUTPUT_DIR: output,
    });
    // The request went out with both headers, and the test inside failed for the cut connection and nothing else.
    expect(received, "what reached the server").toEqual([[`Bearer ${token}`, other]]);
    expect(code, "the exit code of the run inside").toBe(1);

    const pages = readdirSync(output, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("error-context.md"));
    expect(pages, "the error-context.md of the failed test").toHaveLength(1);
    const written = {
      console: printed,
      "error-context.md": readFileSync(path.join(output, pages[0]!), "utf8"),
      "the JSON report": readFileSync(`${output}.json`, "utf8"),
    };
    for (const [place, text] of Object.entries(written)) {
      expect(text, `${place} has the fixed text`).toContain(FORWARD_FAILED);
      expect(text.includes(token), `${place} has the token`).toBe(false);
      expect(text.includes(other), `${place} has the other header`).toBe(false);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
