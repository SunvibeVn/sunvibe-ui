// The pages every visitor opens never import the barrels of auth and workspace, which bring the auth forms, zod and the
// staff screens: the root layout, (marketing) and (public-listing) import their public.ts (W33 S-11, SV-351).
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const eslint = new ESLint({ cwd: ROOT });

/** The messages of the import rule for one import, as if it stood in `file`. */
async function refusals(file, source) {
  const [result] = await eslint.lintText(`import { Thing } from "${source}";\n\nexport const thing = Thing;\n`, {
    filePath: join(ROOT, file),
  });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages.filter(({ ruleId, severity }) => ruleId === "no-restricted-imports" && severity === 2).map(({ message }) => message);
}

const PUBLIC_PAGES = [
  "src/app/layout.tsx",
  "src/app/(marketing)/page.tsx",
  "src/app/(public-listing)/layout.tsx",
  "src/app/(public-listing)/properties/[slug]/page.tsx",
];

test("the pages every visitor opens may not import the auth and workspace barrels", async () => {
  for (const file of PUBLIC_PAGES) {
    for (const feature of ["auth", "workspace"]) {
      const messages = await refusals(file, `@/features/${feature}`);
      assert.equal(messages.length, 1, `${file} imports @/features/${feature}`);
      assert.match(messages[0], new RegExp(`\\(public-listing\\).*'@/features/${feature}/public'`));
    }
  }
});

test("they may import the narrow entries, and still no internals", async () => {
  for (const file of PUBLIC_PAGES) {
    assert.deepEqual(await refusals(file, "@/features/auth/public"), [], file);
    assert.deepEqual(await refusals(file, "@/features/workspace/public"), [], file);
    assert.equal((await refusals(file, "@/features/auth/components/user-menu")).length, 1, file);
  }
});

test("the other areas keep the barrels", async () => {
  assert.deepEqual(await refusals("src/app/(workspace)/workspace/page.tsx", "@/features/workspace"), []);
  assert.deepEqual(await refusals("src/app/(auth)/login/page.tsx", "@/features/auth"), []);
});
