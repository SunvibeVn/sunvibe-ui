import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.join(process.cwd(), "src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((name) => name.replaceAll("\\", "/"))
  .filter((name) => name.endsWith(".tsx") && !name.includes(".test."));

type Component = { file: string; choice: boolean; children: Set<string>; forms: { guarded: boolean; choice: boolean; children: Set<string> }[] };
type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

const attribute = (tag: Tag, name: string) =>
  tag.attributes.properties.find((one): one is ts.JsxAttribute => ts.isJsxAttribute(one) && one.name.getText() === name);
/** A select, a checkbox or a radio button: what a form's reset puts back on screen while React keeps the choice. */
const isChoice = (tag: Tag): boolean => {
  const name = tag.tagName.getText();
  return name === "select" || (name === "input" && /checkbox|radio/.test(attribute(tag, "type")?.getText() ?? ""));
};

/** What each component of a file draws: choices, other components, and its forms with an `action`. */
function componentsOf(file: string, code: string): [string, Component][] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const drawn = (root: ts.Node): Component => {
    const found: Component = { file, choice: false, children: new Set(), forms: [] };
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        found.choice ||= isChoice(node);
        if (/^[A-Z]/.test(node.tagName.getText())) found.children.add(node.tagName.getText());
      }
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === "form" && attribute(node.openingElement, "action")) {
        const { choice, children } = node.children.map(drawn).reduce(
          (all, one) => ({ choice: all.choice || one.choice, children: new Set([...all.children, ...one.children]) }),
          { choice: false, children: new Set<string>() },
        );
        const reset = attribute(node.openingElement, "onReset")?.getText() ?? "";
        found.forms.push({ guarded: /keepFormValues|\.preventDefault\(\)/.test(reset), choice, children });
      }
      ts.forEachChild(node, visit);
    };
    visit(root);
    return found;
  };
  return source.statements.flatMap((statement): [string, Component][] => {
    if (ts.isFunctionDeclaration(statement) && statement.name) return [[statement.name.text, drawn(statement)]];
    if (!ts.isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.map((one) => [one.name.getText(), drawn(one)]);
  });
}

/**
 * The components, as `file: Component`, with a form that has an `action`, a choice and no guard. A choice of the same
 * component counts wherever it is drawn, as a helper may draw it into the form.
 */
function unguarded(sources: Record<string, string>): string[] {
  const all = Object.entries(sources).flatMap(([file, code]) => componentsOf(file, code));
  const drawsChoice = new Set(all.filter(([, one]) => one.choice).map(([name]) => name));
  for (let before = -1; before !== drawsChoice.size; ) {
    before = drawsChoice.size;
    for (const [name, one] of all) if ([...one.children].some((child) => drawsChoice.has(child))) drawsChoice.add(name);
  }
  return all
    .filter(([, one]) => one.forms.some((form) => !form.guarded && (form.choice || one.choice || [...form.children].some((child) => drawsChoice.has(child)))))
    .map(([name, one]) => `${one.file}: ${name}`)
    .sort();
}

// React resets a form after its action, see keepFormValues. A form that holds a choice needs that guard.
describe("forms with an action and a choice", () => {
  it("formReset_everyFormWithAChoiceKeepsIt", () => {
    expect(files.length).toBeGreaterThan(200);
    const sources = Object.fromEntries(files.map((name) => [name, readFileSync(path.join(SRC, name), "utf8")]));
    // Sign-up is closed in a production build (SV-136). Its password fields have to be emptied by the reset, so when it
    // opens only its terms box needs to keep its state.
    expect(unguarded(sources)).toEqual(["features/auth/components/sign-up-details-form.tsx: SignUpDetailsForm"]);
  });

  it("formReset_theCheckSeesAChoiceOfAnotherComponent_andTheGuard", () => {
    const pick = `export const Pick = () => <select value="a" />;\nexport function Row() { return <p><Pick /></p>; }`;
    const form = (guard: string) => `export function Ask() { return <form action={send} ${guard}><Row /></form>; }`;
    expect(unguarded({ "pick.tsx": pick, "ask.tsx": form("") })).toEqual(["ask.tsx: Ask"]);
    expect(unguarded({ "pick.tsx": pick, "ask.tsx": form("onReset={keepFormValues}") })).toEqual([]);
    expect(unguarded({ "pick.tsx": pick, "ask.tsx": form("onReset={(event) => event.preventDefault()}") })).toEqual([]);
    expect(unguarded({ "pick.tsx": pick, "ask.tsx": form("onReset={() => clear()}") })).toEqual(["ask.tsx: Ask"]);
    const rows = `export function Ask() { const row = () => <select />; return <form action={send}>{all.map(row)}</form>; }`;
    expect(unguarded({ "ask.tsx": rows })).toEqual(["ask.tsx: Ask"]);
    expect(unguarded({ "ask.tsx": `export function Ask() { return <form action={send}><input type="text" /></form>; }` })).toEqual([]);
  });
});
