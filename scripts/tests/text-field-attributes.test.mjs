// The text fields of the staff pages and of the owner's request use the same attributes: the lint rule in
// eslint.config.mjs finds one that lacks spellCheck.
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const eslint = new ESLint({ cwd: ROOT });

async function errors(field, file = "src/features/surveys/components/survey/probe-field.tsx") {
  const [result] = await eslint.lintText(`export const ProbeField = (props: any) => ${field};\n`, { filePath: join(ROOT, file) });
  assert.deepEqual(result.messages.filter(({ fatal }) => fatal), []);
  return result.messages.filter(({ ruleId, severity }) => ruleId === "no-restricted-syntax" && severity === 2).length;
}

test("a text field without spellCheck={false} is refused", async () => {
  for (const field of [
    "<Input />",
    '<Input type="text" inputMode="numeric" />',
    "<Input type={props.type} />",
    "<Input {...props} />",
    '<input type="text" />',
    "<Input spellCheck />",
    "<Input spellCheck={true} />",
    "<Input spellCheck={undefined} />",
    "<Textarea spellCheck />",
    "<textarea spellCheck={false} />",
  ]) {
    assert.equal(await errors(field), 1, field);
  }
});

test("a text field with spellCheck={false}, the shared Textarea, and a field without words pass", async () => {
  for (const field of [
    "<Input spellCheck={false} {...props} />",
    '<Input type="date" />',
    '<Input type="datetime-local" />',
    '<input type="radio" />',
    "<Textarea />",
    "<Textarea spellCheck={false} />",
  ]) {
    assert.equal(await errors(field), 0, field);
  }
});

test("the rule covers the pages and the features", async () => {
  assert.equal(await errors("<Input />", "src/features/owner-intake/components/probe-field.tsx"), 1);
  assert.equal(await errors("<Input />", "src/features/inventory-intake/components/probe-field.tsx"), 1);
  assert.equal(await errors("<Input />", "src/app/(workspace)/workspace/probe-field.tsx"), 1);
});
