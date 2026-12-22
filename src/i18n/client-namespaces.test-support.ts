import path from "node:path";
import ts from "typescript";

// Finds which message namespaces the client components of a page read, and which its layouts send (SV-026). It follows
// the imports from the source, so a page, a component or a namespace added later is checked with no list to keep.

/** Reads a file by its path from the repo root, with "/" ("src/app/layout.tsx"); undefined when there is none. */
export type ReadSource = (file: string) => string | undefined;

/** `*` is the whole module: a namespace import, a dynamic import, `export *`. */
type Names = readonly string[] | "*";
/** `locals` are the names it has in the importing file, in the order of `names`; none for `import "x"` and `import("x")`. */
type Link = { specifier: string; names: Names; locals: readonly string[] };
type ReExport = { specifier: string; names: ReadonlyMap<string, string> | "*" };
type Module = {
  isClient: boolean;
  /** Nothing but re-exports: importing one name from it loads no other. */
  isBarrel: boolean;
  imports: Link[];
  reExports: ReExport[];
  namespaces: string[];
  /** String literals and the heads of templates: where a message key would stand. */
  literals: string[];
  provider?: Provider;
};
/** What a layout or a page renders inside its provider, and what it renders outside, by the names in the file. */
type Provider = { area: string; adds: boolean; inside: ReadonlySet<string>; outside: ReadonlySet<string> };

export type NamespaceRead = { namespace: string; file: string };

/** What an area sends, and every text there is in the same language. */
export type AreaTexts = { sent: object; all: object };

const SEGMENT_FILES = ["page", "layout", "template", "loading", "error", "not-found", "default", "forbidden", "unauthorized"];

/** These replace the root layout, so no provider is above them. */
const GLOBAL_FILES = ["global-error", "global-not-found"];
/** Holds the texts of the area "workspace" itself, and takes no messages. */
const WORKSPACE_TAG = "WorkspaceMessagesProvider";
const PROVIDER_TAGS = ["NextIntlClientProvider", "AreaMessagesProvider", WORKSPACE_TAG];

/** The files under src/app that Next renders. */
export function isRenderedFile(file: string): boolean {
  const base = path.posix.basename(file, ".tsx");
  return file.startsWith("src/app/") && file.endsWith(".tsx") && [...SEGMENT_FILES, ...GLOBAL_FILES].includes(base);
}

export function createNamespaceReader(read: ReadSource) {
  const modules = new Map<string, Module>();

  function moduleOf(file: string): Module {
    const known = modules.get(file);
    if (known) return known;
    const parsed = parseModule(file, read(file) ?? "");
    modules.set(file, parsed);
    return parsed;
  }

  function resolve(from: string, specifier: string): string | undefined {
    let base: string;
    if (specifier.startsWith("@/")) base = `src/${specifier.slice(2)}`;
    else if (specifier.startsWith(".")) base = path.posix.join(path.posix.dirname(from), specifier);
    else return undefined;
    if (/\.(?:json|css|png|jpg|svg)$/.test(base)) return undefined;
    const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
      (candidate) => /\.tsx?$/.test(candidate) && read(candidate) !== undefined,
    );
    if (!found) throw new Error(`${from}: cannot find ${specifier}`);
    return found;
  }

  /**
   * What the client components that `entry` renders read, directly or through any import. With `only`, through these
   * names of the entry's imports alone.
   */
  function readsOf(entry: string, only?: ReadonlySet<string>): NamespaceRead[] {
    const reads = new Map<string, NamespaceRead>();
    const seen = new Set<string>();

    function visit(file: string, names: Names, insideClient: boolean) {
      const current = moduleOf(file);
      const client = insideClient || current.isClient;
      const key = `${file}|${client}|${current.isBarrel ? String(names) : ""}`;
      if (seen.has(key)) return;
      seen.add(key);

      if (client) {
        for (const namespace of current.namespaces) reads.set(`${namespace}|${file}`, { namespace, file });
      }
      const follow = (specifier: string, wanted: Names) => {
        const target = resolve(file, specifier);
        if (target) visit(target, wanted, client);
      };
      for (const link of current.imports) {
        const { names: wanted, locals } = link;
        if (!only || file !== entry || locals.length === 0) follow(link.specifier, wanted);
        else if (wanted === "*") {
          if (only.has(locals[0])) follow(link.specifier, "*");
        } else {
          const used = wanted.filter((_, index) => only.has(locals[index]));
          if (used.length > 0) follow(link.specifier, used);
        }
      }
      for (const link of current.reExports) {
        // A module with code of its own is followed whole: its own code may use what it re-exports.
        if (link.names === "*") follow(link.specifier, names);
        else if (names === "*" || !current.isBarrel) follow(link.specifier, [...link.names.values()]);
        else {
          const wanted = names.flatMap((name) => (link.names as ReadonlyMap<string, string>).get(name) ?? []);
          if (wanted.length > 0) follow(link.specifier, wanted);
        }
      }
    }

    visit(entry, "*", false);
    return [...reads.values()];
  }

  /** The messages of the layouts above a file of src/app, its own segment's included: what a page or a provider starts from. */
  function sentAbove(entry: string, textsOf: (area: string) => AreaTexts): AreaTexts {
    const none = { sent: {}, all: {} };
    if (GLOBAL_FILES.includes(path.posix.basename(entry, ".tsx"))) return none;
    const folders = path.posix.dirname(entry).split("/").slice(1);
    return folders
      .map((_, index) => `src/${folders.slice(0, index + 1).join("/")}/layout.tsx`)
      .filter((layout) => layout !== entry && read(layout) !== undefined)
      .reduce<AreaTexts>((above, layout) => under(above, moduleOf(layout).provider, textsOf), none);
  }

  /** AreaMessagesProvider adds to what is above it, the other providers replace it. */
  function under(above: AreaTexts, provider: Provider | undefined, textsOf: (area: string) => AreaTexts): AreaTexts {
    if (!provider) return above;
    const own = textsOf(provider.area);
    return provider.adds ? { sent: { ...above.sent, ...own.sent }, all: { ...above.all, ...own.all } } : own;
  }

  /**
   * What the client components of `entry` read and are not sent; empty when every text is there. Beside its own provider
   * a file renders with the texts from above only, such as a header next to a provider around `children`.
   */
  function missingIn(entry: string, textsOf: (area: string) => AreaTexts): string[] {
    const above = sentAbove(entry, textsOf);
    const { provider } = moduleOf(entry);
    const inside = missingOf(readsOf(entry, provider?.inside), under(above, provider, textsOf));
    const outside = provider ? missingOf(readsOf(entry, provider.outside), above) : [];
    return [...new Set([...inside, ...outside])].map((missing) => `${entry} is not sent ${missing}`);
  }

  function missingOf(reads: NamespaceRead[], { sent, all }: AreaTexts): string[] {
    return reads.flatMap(({ namespace, file }) => {
      const part = at(sent, namespace);
      if (part === undefined) return [`"${namespace}", which ${file} reads`];
      const whole = at(all, namespace);
      if (part === whole || !isGroup(part) || !isGroup(whole)) return [];
      // Only some groups of the namespace are sent: no key of another group may stand in the file.
      return moduleOf(file)
        .literals.filter((literal) => {
          const [group, ...rest] = literal.split(".");
          return rest.length > 0 && group in whole && !(group in part);
        })
        .map((literal) => `"${namespace}.${literal}", which ${file} reads`);
    });
  }

  return { readsOf, missingIn, providerOf: (file: string) => moduleOf(file).provider };
}

const isGroup = (value: unknown): value is object => typeof value === "object" && value !== null;

/** A namespace may be a path, as in useTranslations("Workspace.menu"). */
function at(messages: object, namespace: string): unknown {
  return namespace
    .split(".")
    .reduce<unknown>((group, name) => (isGroup(group) ? (group as Record<string, unknown>)[name] : undefined), messages);
}

function parseModule(file: string, source: string): Module {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const result: Module = { isClient: false, isBarrel: true, imports: [], reExports: [], namespaces: [], literals: [] };
  const hooks = new Set<string>();
  let inDirectives = true;

  for (const statement of tree.statements) {
    const isDirective = inDirectives && ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression);
    if (isDirective) {
      if ((statement.expression as ts.StringLiteral).text === "use client") result.isClient = true;
      continue;
    }
    inDirectives = false;
    if (ts.isImportDeclaration(statement)) {
      const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
      const { names, locals } = importedNames(statement.importClause);
      if (specifier.startsWith("use-intl")) throw new Error(`${file}: import from "next-intl", not from "${specifier}"`);
      if (specifier === "next-intl") {
        if (names === "*") throw new Error(`${file}: import useTranslations by its name from "next-intl"`);
        for (const element of namedImports(statement.importClause)) {
          if ((element.propertyName ?? element.name).text === "useTranslations") hooks.add(element.name.text);
        }
      }
      if (names === "*" || names.length > 0) result.imports.push({ specifier, names, locals });
      result.isBarrel = false;
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      if (statement.isTypeOnly) continue;
      const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
      if (/^(?:next|use)-intl/.test(specifier)) throw new Error(`${file}: a module does not pass on what it takes from "${specifier}"`);
      const clause = statement.exportClause;
      if (clause && ts.isNamespaceExport(clause)) {
        // `export * as x from`: whoever imports x can use everything in it.
        result.imports.push({ specifier, names: "*", locals: [] });
      } else if (clause && ts.isNamedExports(clause)) {
        const names = clause.elements
          .filter((element) => !element.isTypeOnly)
          .map((element) => [element.name.text, (element.propertyName ?? element.name).text] as const);
        if (names.length > 0) result.reExports.push({ specifier, names: new Map(names) });
      } else result.reExports.push({ specifier, names: "*" });
    } else if (!ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) {
      result.isBarrel = false;
    }
  }

  function visit(node: ts.Node) {
    if (ts.isIdentifier(node) && hooks.has(node.text) && !ts.isImportSpecifier(node.parent) && !isCallee(node)) {
      throw new Error(`${file}: useTranslations is only called, not renamed or passed on, so that every reader is seen`);
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) result.literals.push(node.text);
    if (ts.isCallExpression(node)) {
      const [argument] = node.arguments;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && argument && ts.isStringLiteralLike(argument)) {
        result.imports.push({ specifier: argument.text, names: "*", locals: [] });
      }
      if (ts.isIdentifier(node.expression) && hooks.has(node.expression.text)) {
        if (!argument || !ts.isStringLiteralLike(argument)) {
          throw new Error(`${file}: useTranslations takes its namespace as a literal, so that what a page needs can be checked`);
        }
        result.namespaces.push(argument.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  result.provider = providerIn(file, tree);
  return result;
}

const isCallee = (node: ts.Identifier) => ts.isCallExpression(node.parent) && node.parent.expression === node;

function providerIn(file: string, tree: ts.SourceFile): Provider | undefined {
  const providers: ts.Node[] = [];
  const isProviderTag = (node: ts.JsxOpeningLikeElement) => PROVIDER_TAGS.includes(node.tagName.getText(tree));
  function find(node: ts.Node) {
    if (ts.isJsxElement(node) && isProviderTag(node.openingElement)) providers.push(node);
    if (ts.isJsxSelfClosingElement(node) && isProviderTag(node)) providers.push(node);
    ts.forEachChild(node, find);
  }
  find(tree);
  if (providers.length === 0 || !isRenderedFile(file)) return undefined;

  const [provider] = providers;
  const element = ts.isJsxElement(provider) ? provider.openingElement : (provider as ts.JsxSelfClosingElement);
  const tag = element.tagName.getText(tree);
  const area = tag === WORKSPACE_TAG ? "workspace" : /\bmessages=\{messagesFor\(\s*"([^"]+)"\s*\)\}/.exec(element.getText(tree))?.[1];
  if (providers.length > 1 || !area) {
    throw new Error(`${file}: one provider, WorkspaceMessagesProvider or one with messages={messagesFor("<area>")} (src/i18n/area-messages.server.ts)`);
  }
  const inside = new Set<string>();
  const outside = new Set<string>();
  function collect(node: ts.Node, names: Set<string>) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, (child) => collect(child, child === provider ? inside : names));
  }
  collect(tree, outside);
  return { area, adds: tag === "AreaMessagesProvider", inside, outside };
}

function namedImports(clause: ts.ImportClause | undefined): readonly ts.ImportSpecifier[] {
  const bindings = clause?.namedBindings;
  if (!clause || clause.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) return [];
  return bindings.elements.filter((element) => !element.isTypeOnly);
}

/** The names an import loads: none for types alone, `*` for `import * as x` and for `import "x"`. */
function importedNames(clause: ts.ImportClause | undefined): Pick<Link, "names" | "locals"> {
  if (!clause) return { names: "*", locals: [] };
  if (clause.isTypeOnly) return { names: [], locals: [] };
  if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
    // With a default import beside it, both names stand for the whole module.
    return { names: "*", locals: clause.name ? [] : [clause.namedBindings.name.text] };
  }
  const elements = namedImports(clause);
  const names = elements.map((element) => (element.propertyName ?? element.name).text);
  const locals = elements.map((element) => element.name.text);
  return clause.name ? { names: ["default", ...names], locals: [clause.name.text, ...locals] } : { names, locals };
}
