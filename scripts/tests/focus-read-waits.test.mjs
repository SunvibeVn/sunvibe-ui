// The lint rule against a check of the focus that runs before the effects of what the test waited for (SV-428).
// Run: node --test "scripts/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const eslint = new ESLint({ cwd: ROOT });

/** How often the rule refuses these statements of one test. */
async function refusals(statements, file = "src/features/surveys/components/thing.test.tsx") {
  const [result] = await eslint.lintText(`it("a case", async () => {\n${statements.join("\n")}\n});\n`, { filePath: join(ROOT, file) });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages.filter(({ ruleId, severity }) => ruleId === "sunvibe/focus-read-waits" && severity === 2).length;
}

const CHECK = "expect(document.activeElement).toBe(box);";

test("a check of the focus right after a wait is refused, also behind other checks and queries", async () => {
  for (const before of [
    ['await screen.findByText("Late");'],
    ['const alert = await screen.findByRole("alert");'],
    ['expect(await screen.findByText("Late")).toBeTruthy();', 'expect(box.value).toBe("");'],
    ["await waitFor(() => expect(rows()).toHaveLength(5));"],
    ["for (const call of calls) await waitFor(() => expect(call).toHaveBeenCalled());"],
    ['const alert = await screen.findByRole("alert");', 'const list = within(alert).getByRole("list");'],
  ]) {
    assert.equal(await refusals([...before, CHECK]), 1, before.join(" "));
  }
  assert.equal(await refusals(['await screen.findByText("Late");', "expect([rows(), document.activeElement === box]).toEqual([5, true]);"]), 1);
  assert.equal(await refusals(['await screen.findByText("Late");', `if (moved) box.click();\nelse ${CHECK}`]), 1, "in an else");
  assert.equal(await refusals(['await screen.findByText("Late");', `for (const box of boxes) {\n${CHECK}\n}`]), 1, "in a for");
  assert.equal(await refusals(['await screen.findByText("Late");', `try {\n${CHECK}\n} finally {\nbox.remove();\n}`]), 1, "in a try");
});

test("a check that waits, or follows the helper, an event, act or a render, is accepted", async () => {
  assert.equal(await refusals(['await screen.findByText("Late");', "await waitFor(() => expect(document.activeElement).toBe(box));"]), 0);
  for (const between of [
    "runPendingEffects();",
    "fireEvent.click(await screen.findByRole('button'));",
    "await act(async () => answer());",
    "rerender(page());",
    "await settle();",
    "box.focus();",
  ]) {
    assert.equal(await refusals(['await screen.findByText("Late");', between, CHECK]), 0, between);
  }
  assert.equal(await refusals([CHECK]), 0);
  assert.equal(await refusals(['await screen.findByText("Late");', "expect(press('Move up')).toBe('Move down');", CHECK]), 0, "press");
  assert.equal(await refusals(['await screen.findByText("Late");', `try {\nfireEvent.click(box);\n} finally {\n${CHECK}\n}`]), 0, "in a finally");
  // The wait was for the focus itself, or belongs to a helper that has not run.
  assert.equal(await refusals(["await waitFor(() => expect(document.activeElement).toBe(box));", "expect(document.activeElement?.textContent).toBe('');"]), 0);
  assert.equal(await refusals(['const open = async () => { await screen.findByText("Late"); };', CHECK]), 0);
});

test("only render tests are read", async () => {
  assert.equal(await refusals(['await screen.findByText("Late");', CHECK], "e2e/thing.spec.ts"), 0);
});
