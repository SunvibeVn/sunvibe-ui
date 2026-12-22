import path from "node:path";
import ts from "typescript";

// Finds which message namespaces the client components of a page read, and which its layouts send (SV-026). It follows
// the imports from the source, so a page, a component or a namespace added later is checked with no list to keep.

/** Reads a file by its path from the repo root, with "/" ("src/app/layout.tsx"); undefined when there is none. */
export type ReadSource = (file: string) => string | undefined;

/** `*` is the whole module: a namespace import, a dynamic import, `export *`. */
type Names = readonly string[] | "*";
type Link = { specifier: string; names: Names };
type ReExport = { specifier: string; names: ReadonlyMap<string, string> | "*" };
type Module = {
  isClient: boolean;
  /** Nothing but re-exports: importing one name from it loads no other. */
  isBarrel: boolean;
  imports: Link[];
  reExports: ReExport[];
  namespaces: string[];
};

export type NamespaceRead = { namespace: string; file: string };

const SEGMENT_FILES = ["page", "layout", "template", "loading", "error", "not-found", "default", "forbidden", "unauthorized"];

/** The files under src/app that Next renders. */
export function isRenderedFile(file: string): boolean {
  const base = path.posix.basename(file, ".tsx");
  return file.startsWith("src/app/") && file.endsWith(".tsx") && [...SEGMENT_FILES, "global-error"].includes(base);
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

  /** What the client components that `entry` renders read, directly or through any import. */
  function readsOf(entry: string): NamespaceRead[] {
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
      for (const link of current.imports) follow(link.specifier, link.names);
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

  /**
   * The messages a file of src/app renders under: those of the layouts above it, its own segment's included, then its own
   * provider. NextIntlClientProvider replaces what is above it, AreaMessagesProvider adds to it.
   */
  function sentTo(entry: string, messagesFor: (area: string) => object): object {
    if (path.posix.basename(entry) === "global-error.tsx") return {};
    const folders = path.posix.dirname(entry).split("/").slice(1);
    const layouts = folders.map((_, index) => `src/${folders.slice(0, index + 1).join("/")}/layout.tsx`);
    return [...new Set([...layouts, entry])].reduce<object>((sent, file) => {
      const provider = providerOf(file, read(file) ?? "");
      if (!provider) return sent;
      return provider.adds ? { ...sent, ...messagesFor(provider.area) } : messagesFor(provider.area);
    }, {});
  }

  /** What the client components of `entry` read and are not sent; empty when every text is there. */
  function missingIn(entry: string, messagesFor: (area: string) => object): string[] {
    const sent = sentTo(entry, messagesFor);
    return readsOf(entry)
      .filter(({ namespace }) => !holds(sent, namespace))
      .map(({ namespace, file }) => `${entry} is not sent "${namespace}", which ${file} reads`);
  }

  return { readsOf, sentTo, missingIn };
}

/** The provider a file renders and the area it sends. */
export function providerOf(file: string, source: string): { area: string; adds: boolean } | undefined {
  const tags = [...source.matchAll(/<(NextIntlClientProvider|AreaMessagesProvider)\b/g)];
  if (tags.length === 0) return undefined;
  const areas = [...source.matchAll(/\bmessagesFor\(\s*"([^"]+)"\s*\)/g)];
  if (tags.length > 1 || areas.length !== 1) {
    throw new Error(`${file}: one provider, with messages from messagesFor("<area>") (src/i18n/area-messages.server.ts)`);
  }
  return { area: areas[0][1], adds: tags[0][1] === "AreaMessagesProvider" };
}

/** A namespace may be a path, as in useTranslations("Workspace.menu"). */
function holds(messages: object, namespace: string): boolean {
  let current: unknown = messages;
  for (const part of namespace.split(".")) {
    if (typeof current !== "object" || current === null || !(part in current)) return false;
    current = (current as Record<string, unknown>)[part];
  }
  return true;
}

function parseModule(file: string, source: string): Module {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const result: Module = { isClient: false, isBarrel: true, imports: [], reExports: [], namespaces: [] };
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
      const names = importedNames(statement.importClause);
      if (specifier === "next-intl") {
        if (names === "*") throw new Error(`${file}: import useTranslations by its name from "next-intl"`);
        for (const element of namedImports(statement.importClause)) {
          if ((element.propertyName ?? element.name).text === "useTranslations") hooks.add(element.name.text);
        }
      }
      if (names === "*" || names.length > 0) result.imports.push({ specifier, names });
      result.isBarrel = false;
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      if (statement.isTypeOnly) continue;
      const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
      const clause = statement.exportClause;
      if (clause && ts.isNamedExports(clause)) {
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
    if (ts.isCallExpression(node)) {
      const [argument] = node.arguments;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && argument && ts.isStringLiteralLike(argument)) {
        result.imports.push({ specifier: argument.text, names: "*" });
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
  return result;
}

function namedImports(clause: ts.ImportClause | undefined): readonly ts.ImportSpecifier[] {
  const bindings = clause?.namedBindings;
  if (!clause || clause.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) return [];
  return bindings.elements.filter((element) => !element.isTypeOnly);
}

/** The names an import loads: none for types alone, `*` for `import * as x` and for `import "x"`. */
function importedNames(clause: ts.ImportClause | undefined): Names {
  if (!clause) return "*";
  if (clause.isTypeOnly) return [];
  if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) return "*";
  const names = namedImports(clause).map((element) => (element.propertyName ?? element.name).text);
  return clause.name ? ["default", ...names] : names;
}
