// ESLint rule for render tests (SV-428). `findBy...` and `waitFor` wait for a commit outside `act`: what they wait for is on
// the page before the effects of that commit run. A check of the focus right after one passes or fails by the load of the
// machine. The rule reads backwards from the check, out through `if`, `for` and `try`, over other checks and queries only. Any
// other statement ends the search, so the rule misses some cases, and a report is rarely a false alarm. It does not follow
// helpers that wait, and it does not see a test that moves the focus itself before a late effect does. A helper called inside
// `expect(...)` is taken for a query, except `press`.

const POLLED = /\bawait\b[^]*\b(?:find(?:All)?By\w+|waitFor(?:ElementToBeRemoved)?)\s*\(/;
const RUNS_EFFECTS = /\b(?:act|fireEvent(?:\.\w+)?|render|rerender\w*|press)\s*\(/;
/** A check, or a query kept under a name. */
const PASSED_OVER = /^(?:expect\s*\(|const\s[^]*?=\s*(?:within\s*\([^]*\)\s*\.|screen\s*\.)\s*(?:get|query)(?:All)?By)/;

const isFunction = (node) => /Function/.test(node?.type ?? "");
/** `const open = async () => ...`: what is inside runs later, if at all. */
const definesFunction = (node) => isFunction(node) || (node.declarations ?? []).some(({ init }) => isFunction(init));

/** The statements that ran before `node`, the nearest first, up to the start of its function. */
function* statementsBefore(node) {
  for (let at = node; at.parent && !isFunction(at); at = at.parent) {
    // What a `catch` or `finally` follows is the body of its `try`, wherever that stopped: the search ends.
    if (at.parent.type === "TryStatement" && at !== at.parent.block) return;
    const block = at.parent.body;
    if (Array.isArray(block)) yield* block.slice(0, block.indexOf(at)).reverse();
  }
}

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
        for (const before of statementsBefore(node)) {
          if (definesFunction(before)) continue;
          const statement = text(before);
          // A wait for the focus itself: its effect has run.
          if (RUNS_EFFECTS.test(statement) || (POLLED.test(statement) && statement.includes("document.activeElement"))) return;
          if (POLLED.test(statement)) return void context.report({ node, messageId: "wait" });
          if (!PASSED_OVER.test(statement)) return;
        }
      },
    };
  },
};

export default focusReadWaits;
