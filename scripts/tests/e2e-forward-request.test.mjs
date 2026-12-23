// The E2E specs hand a request on to the API through one shared helper, e2e/support/forward-request.ts, whose error
// text is fixed; the lint rule in eslint.config.mjs refuses a bare `.fetch()` in e2e/ (SV-418).
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { ESLint } from "eslint";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HELPER = join(ROOT, "e2e", "support", "forward-request.ts");
const eslint = new ESLint({ cwd: ROOT });

/** How often the rule refuses `code`, as if it stood in `file`. */
async function refusals(code, file = "e2e/workspace/new.spec.ts") {
  const [result] = await eslint.lintText(`export const handler = async (route: any) => {\n  ${code}\n};\n`, {
    filePath: join(ROOT, file),
  });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages.filter(({ ruleId, severity }) => ruleId === "no-restricted-syntax" && severity === 2).length;
}

test("the helper hands back the answer of the API", async () => {
  const { forwardRequest } = await import(pathToFileURL(HELPER));
  const answer = { status: () => 200 };
  assert.equal(await forwardRequest({ fetch: async () => answer }), answer);
});

test("no answer: the error is the fixed text, with nothing of the first error", async () => {
  const { forwardRequest, FORWARD_FAILED } = await import(pathToFileURL(HELPER));
  const first = "text-of-the-first-error";
  const error = await forwardRequest({ fetch: () => Promise.reject(new Error(first)) }).then(
    () => assert.fail("the helper answered"),
    (thrown) => thrown,
  );
  assert.equal(error.message, FORWARD_FAILED);
  assert.ok(!("cause" in error), "a cause is kept");
  assert.ok(!inspect(error, { depth: null, showHidden: true }).includes(first), "the first error is kept");
});

test("a bare .fetch() in e2e/ is refused, whatever the route is called", async () => {
  assert.equal(await refusals("return route.fetch();"), 1);
  assert.equal(await refusals("const answer = await route.fetch({ timeout: 1 }); return answer;"), 1);
  assert.equal(await refusals("const other = route; await other.fetch();", "e2e/phone/new.spec.ts"), 1);
  assert.equal(await refusals("await route?.fetch();", "e2e/support/new.ts"), 1);
  assert.equal(await refusals('await route["fetch"]();', "e2e/new.spec.ts"), 1);
});

test("a handler that takes the error, or that is not a function written there, is refused", async () => {
  assert.equal(await refusals("return route.fetch().catch((error: unknown) => { throw error; });"), 1);
  assert.equal(await refusals("return route.fetch().catch(console.error);"), 1);
  assert.equal(await refusals("return route.fetch().catch();"), 1);
  assert.equal(await refusals("return route.fetch().then(() => null);"), 1);
});

test("the helper, and a handler that cannot see the error, pass", async () => {
  assert.equal(await refusals("return route.fetch().catch(() => { throw new Error('no answer'); });"), 0);
  assert.equal((await eslint.lintFiles([HELPER]))[0].messages.length, 0);
});
