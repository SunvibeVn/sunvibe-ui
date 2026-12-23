// The E2E specs share one way to type seed credentials, fillSeedPassword of e2e/support/auth.ts; the lint rule in
// eslint.config.mjs refuses another one in e2e/ (SV-332, SV-134). It reads one call at a time: a value that a function
// got as a parameter, or that was copied into a variable first, is the review's to see.
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const eslint = new ESLint({ cwd: ROOT });

/** How often the rule refuses `code`, as if it stood in `file`. */
async function refusals(code, file = "e2e/workspace/new.spec.ts") {
  const [result] = await eslint.lintText(`export const step = async (page: any, field: any, account: any) => {\n  ${code}\n};\n`, {
    filePath: join(ROOT, file),
  });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages.filter(({ ruleId, severity }) => ruleId === "no-restricted-syntax" && severity === 2).length;
}

test("the password of an account typed by a Playwright call is refused, in every folder of e2e/", async () => {
  assert.equal(await refusals("await field.fill(account.password);"), 1);
  assert.equal(await refusals('await page.getByLabel("Password").fill(account.password);', "e2e/new.spec.ts"), 1);
  assert.equal(await refusals('await page.fill("#password", account.password);', "e2e/phone/new.spec.ts"), 1);
  assert.equal(await refusals("await field?.fill(account.password);", "e2e/support/new.ts"), 1);
  assert.equal(await refusals('await field["fill"](account["password"]);'), 1);
});

test("a fallback, an assertion or a template around the value changes nothing", async () => {
  assert.equal(await refusals('await field.fill(account.password ?? "");'), 1);
  assert.equal(await refusals("await field.fill(account.password!);"), 1);
  assert.equal(await refusals("await field.fill(`${account.password}`);"), 1);
  assert.equal(await refusals('await field.fill(process.env.E2E_SALE_PASSWORD ?? "");'), 1);
});

test("the other calls that type are refused too", async () => {
  assert.equal(await refusals("await field.pressSequentially(account.password);"), 1);
  assert.equal(await refusals("await field.type(account.password);"), 1);
  assert.equal(await refusals("await page.keyboard.type(account.password);"), 1);
  assert.equal(await refusals("await page.keyboard.insertText(account.password);"), 1);
});

test("the shared helper, other fields and throwaway values pass", async () => {
  assert.equal(await refusals("await fillSeedPassword(field, account.password);"), 0);
  assert.equal(await refusals("await field.fill(account.email);"), 0);
  assert.equal(await refusals('await field.fill("not-the-password");'), 0);
  assert.equal(await refusals("await account.password.fill(account.email);"), 0);
});

test("the rule of e2e/ about forwarded requests still holds beside it", async () => {
  assert.equal(await refusals("await page.fetch(); await field.fill(account.password);"), 2);
});

test("no E2E file of the repo types seed credentials another way", async () => {
  const found = (await eslint.lintFiles(["e2e"])).flatMap(({ filePath, messages }) =>
    messages.filter(({ ruleId }) => ruleId === "no-restricted-syntax").map(({ line }) => `${filePath}:${line}`),
  );
  assert.deepEqual(found, []);
});
