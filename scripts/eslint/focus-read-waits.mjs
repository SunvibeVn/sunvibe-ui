// ESLint rule for render tests (SV-428). `findBy...` and `waitFor` wait for a commit outside `act`: what they wait for is on
// the page before the effects of that commit run. A check of the focus right after one passes or fails by the load of the
// machine. The rule reads the statements of one block backwards from the check, over plain checks and queries only; anything
// that can run the effects (`fireEvent`, `act`, `render`, a helper) ends the search, so what it reports is such a check.

const POLLED = /\bawait\b[^]*\b(?:find(?:All)?By\w+|waitFor(?:ElementToBeRemoved)?)\s*\(/;
const RUNS_EFFECTS = /\b(?:act|fireEvent(?:\.\w+)?|render|rerender\w*)\s*\(/;
/** A check, or a query kept under a name: neither runs an effect. */
const PASSED_OVER = /^(?:expect\s*\(|const\s[^]*?=\s*(?:within\s*\([^]*\)\s*\.|screen\s*\.)\s*(?:get|query)(?:All)?By)/;

const focusReadWaits = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      wait:
        "The effects of what this test just waited for may not have run yet. The focus moved: await waitFor(() => expect(document.activeElement)...). " +
        "It did not move: call runPendingEffects() of @/lib/pending-effects.test-support first (SV-428).",
    },
  },
  create(context) {
    const text = (node) => context.sourceCode.getText(node);
    return {
      ExpressionStatement(node) {
        const check = text(node);
        if (!check.startsWith("expect(") || !check.includes("document.activeElement")) return;
        const block = node.parent.body;
        if (!Array.isArray(block)) return;
        for (const before of block.slice(0, block.indexOf(node)).reverse()) {
          const statement = text(before);
          if (RUNS_EFFECTS.test(statement)) return;
          if (POLLED.test(statement)) return void context.report({ node, messageId: "wait" });
          if (!PASSED_OVER.test(statement)) return;
        }
      },
    };
  },
};

export default focusReadWaits;
