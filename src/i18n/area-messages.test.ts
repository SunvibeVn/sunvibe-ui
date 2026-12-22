import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { messagesFor, type MessageArea } from "./area-messages.server";
import { type AreaTexts, createNamespaceReader, isRenderedFile } from "./client-namespaces.test-support";
import en from "./messages/en.json";
import vi from "./messages/vi.json";

// SV-026: a page is sent only the namespaces its area names, so a text that is not sent would show its key instead.

const REPO = fileURLToPath(new URL("../..", import.meta.url));

const readFile = (file: string): string | undefined => {
  const full = path.join(REPO, file);
  return existsSync(full) && statSync(full).isFile() ? readFileSync(full, "utf8") : undefined;
};
const sources = readdirSync(path.join(REPO, "src"), { recursive: true, encoding: "utf8" })
  .map((file) => `src/${file.replaceAll("\\", "/")}`)
  .filter((file) => /\.tsx?$/.test(file) && !/\.test(?:-support)?\.tsx?$/.test(file));
const rendered = sources.filter(isRenderedFile).sort();
const textsOf = (area: string): AreaTexts => {
  // Not an area of messagesFor: WorkspaceMessagesProvider has every English text (its own test).
  if (area === "workspace") return { sent: en, all: en };
  return { sent: messagesFor(area as MessageArea), all: area === "property-confirmations" ? en : vi };
};

describe("every page is sent the texts its client components read (SV-026)", () => {
  const reader = createNamespaceReader(readFile);

  it("checks the pages, and the error and not-found pages", () => {
    expect(rendered).toEqual(
      expect.arrayContaining([
        "src/app/layout.tsx",
        "src/app/error.tsx",
        "src/app/global-error.tsx",
        "src/app/not-found.tsx",
        "src/app/(marketing)/page.tsx",
        "src/app/(marketing)/list-with-us/error.tsx",
        "src/app/(public-listing)/properties/[slug]/not-found.tsx",
      ]),
    );
  });

  // Red here: on a workspace page, the namespace is not in en.json. On any other page, it is named in
  // src/i18n/area-messages.server.ts as one this area does not read. Add it to the area there, or take it off the list so
  // that every page gets it. In a layout or page with a provider, an element that is written outside the provider gets
  // only the texts from above: move it inside, or into a file of its own.
  it.each(rendered)("%s", (file) => {
    expect(reader.missingIn(file, textsOf)).toEqual([]);
  });

  it("finds what the pages read, through the entries of the features", () => {
    const namespacesOf = (file: string) => new Set(reader.readsOf(file).map((read) => read.namespace));
    expect(namespacesOf("src/app/(marketing)/list-with-us/page.tsx")).toContain("OwnerIntake");
    expect(namespacesOf("src/app/(marketing)/layout.tsx")).toContain("WorkspaceEntry");
    expect(namespacesOf("src/app/(workspace)/workspace/layout.tsx")).toContain("Workspace.menu");
    expect(namespacesOf("src/app/(workspace)/workspace/owner-leads/page.tsx")).toContain("OwnerLeads");
    // A server component reads the whole catalogue: nothing to send.
    expect(namespacesOf("src/app/(marketing)/page.tsx")).not.toContain("Home");
  });

  it("knows every provider: only a layout or a page holds one, with the messages of an area", () => {
    const holders = sources.filter((file) => /<(?:NextIntlClientProvider|AreaMessagesProvider|WorkspaceMessagesProvider)\b/.test(readFile(file) ?? ""));
    const others = holders.filter((file) => !/^src\/app\/(?:.+\/)?(?:layout|page)\.tsx$/.test(file));
    expect(others).toEqual([
      "src/components/layout/area-messages-provider.tsx",
      "src/components/layout/workspace-messages-provider.tsx",
    ]);
    for (const file of holders.filter(isRenderedFile)) expect(reader.providerOf(file), file).toBeDefined();
  });

  // Browser code that imports a catalogue puts all of it in a script of every page that loads the module. A module of a
  // feature may be browser code without saying so: a client component imports it.
  it("loads the staff texts in the workspace alone (SV-412)", () => {
    const holders = sources.filter((file) => /<WorkspaceMessagesProvider\b/.test(readFile(file) ?? ""));
    expect(holders).toEqual(["src/app/(workspace)/workspace/layout.tsx"]);

    const importsCatalogue = /^import (?!type\b)[^;]*messages\/(?:en|vi)\.json["']|\bimport\(\s*["'][^"']*messages\/(?:en|vi)\.json/m;
    const inBrowser = sources.filter(
      (file) => file.startsWith("src/features/") || /^\s*["']use client["']/m.test(readFile(file) ?? ""),
    );
    expect(inBrowser.filter((file) => importsCatalogue.test(readFile(file) ?? ""))).toEqual([
      "src/components/layout/workspace-messages-provider.tsx",
    ]);
  });

  it("has no page in JavaScript, which the check would not read", () => {
    const files = readdirSync(path.join(REPO, "src/app"), { recursive: true, encoding: "utf8" });
    expect(files.filter((file) => /\.jsx?$/.test(file))).toEqual([]);
  });
});

describe("messagesFor (SV-026)", () => {
  it("messagesFor_root_leavesOutWhatOneAreaOrTheServerReads", () => {
    const names = Object.keys(messagesFor("root"));
    expect(names).toEqual(expect.arrayContaining(["Session", "SiteError", "WorkspaceEntry"]));
    for (const name of ["OwnerIntake", "ListingDetail", "ListingSearch", "Home", "NotFound", "SiteFooter", "TestEnvironment"]) {
      expect(names, name).not.toContain(name);
    }
  });

  it("messagesFor_propertyConfirmations_noStaffTexts", () => {
    const messages = messagesFor("property-confirmations");
    expect(Object.keys(messages)).toEqual(["Session", "InventoryIntake"]);
    expect(Object.keys(messages.InventoryIntake)).toEqual(["account", "assetType"]);
  });
});

describe("the check itself", () => {
  const LAYOUT = `import { NextIntlClientProvider } from "next-intl";
export default function L({ children }) { return <NextIntlClientProvider messages={messagesFor("root")}>{children}</NextIntlClientProvider>; }`;
  const all = { Shared: {}, Shop: { form: { send: "Send" }, list: { empty: "None" } }, Staff: {} };
  const areas: Record<string, object> = {
    root: { Shared: all.Shared },
    shop: { Shop: all.Shop },
    "shop-form": { Shop: { form: all.Shop.form } },
    staff: { Staff: all.Staff },
    workspace: { Staff: all.Staff },
  };
  const reads = (namespace: string) => `"use client";
import { useTranslations } from "next-intl";
export function C() { return useTranslations("${namespace}")("a"); }`;

  const layout = (provider: string, area: string) => `export default () => <${provider} messages={messagesFor("${area}")} />;`;

  const missing = (files: Record<string, string>, entry = "src/app/page.tsx") =>
    createNamespaceReader((file) => ({ "src/app/layout.tsx": LAYOUT, ...files })[file]).missingIn(entry, (area) => ({ sent: areas[area], all }));

  it("names the page, the namespace and the component of a text that is not sent", () => {
    const page = `import { C } from "@/features/x"; export default () => <C />;`;
    const files = { "src/app/page.tsx": page, "src/features/x/index.ts": `export { C } from "./c";`, "src/features/x/c.tsx": reads("Shop") };
    expect(missing(files)).toEqual(['src/app/page.tsx is not sent "Shop", which src/features/x/c.tsx reads']);
    expect(missing({ ...files, "src/features/x/c.tsx": reads("Shared") })).toEqual([]);
  });

  it("follows a plain module into the browser, a dynamic import and a star export", () => {
    const hook = `import { useTranslations } from "next-intl"; export const useC = () => useTranslations("Shop");`;
    const client = (load: string) => ({ "src/app/page.tsx": `"use client"; ${load}`, "src/x.ts": hook, "src/all.ts": `export * from "./x";` });
    expect(missing(client(`import { useC } from "@/x"; export default useC;`))).toHaveLength(1);
    expect(missing(client(`const C = dynamic(() => import("@/x")); export default C;`))).toHaveLength(1);
    expect(missing(client(`import { useC } from "@/all"; export default useC;`))).toHaveLength(1);
  });

  it("leaves out a server component, a type and the other names of an entry", () => {
    const server = `import { useTranslations } from "next-intl"; export const S = () => useTranslations("Shop")("a");`;
    expect(missing({ "src/app/page.tsx": `import { S } from "../s"; export default S;`, "src/s.tsx": server })).toEqual([]);
    expect(missing({ "src/app/page.tsx": `import type { C } from "../c"; export default 1;`, "src/c.tsx": reads("Shop") })).toEqual([]);
    const entry = `export { C } from "./c"; export { D } from "./d";`;
    const files = { "src/index.ts": entry, "src/c.tsx": reads("Shop"), "src/d.tsx": reads("Shared") };
    expect(missing({ ...files, "src/app/page.tsx": `import { D } from "../index"; export default D;` })).toEqual([]);
    expect(missing({ ...files, "src/app/page.tsx": `import { C } from "../index"; export default C;` })).toHaveLength(1);
  });

  it("adds an area to the layouts above it, and a plain provider replaces them", () => {
    const page = `import { C } from "@/c"; import { S } from "@/s"; export default 1;`;
    const files = { "src/app/(a)/b/page.tsx": page, "src/c.tsx": reads("Shop.form"), "src/s.tsx": reads("Shared").replace("C()", "S()") };
    const entry = "src/app/(a)/b/page.tsx";
    expect(missing({ ...files, "src/app/(a)/layout.tsx": layout("AreaMessagesProvider", "shop") }, entry)).toEqual([]);
    expect(missing({ ...files, "src/app/(a)/layout.tsx": layout("NextIntlClientProvider", "shop") }, entry)).toHaveLength(1);
    expect(missing({ ...files, "src/app/(a)/layout.tsx": layout("NextIntlClientProvider", "staff") }, entry)).toHaveLength(2);
  });

  it("the workspace provider has its own texts, and replaces the ones above", () => {
    const files = {
      "src/app/w/layout.tsx": `export default ({ children }) => <WorkspaceMessagesProvider>{children}</WorkspaceMessagesProvider>;`,
      "src/app/w/page.tsx": `import { C } from "@/c"; import { S } from "@/s"; export default 1;`,
      "src/c.tsx": reads("Staff"),
      "src/s.tsx": reads("Shared"),
    };
    expect(missing(files, "src/app/w/page.tsx")).toEqual(['src/app/w/page.tsx is not sent "Shared", which src/s.tsx reads']);
  });

  it("a header beside the provider gets only the texts from above it", () => {
    const layout = (body: string) => `import { C } from "@/c"; export default ({ children }) => ${body};`;
    const provider = (children: string) => `<AreaMessagesProvider messages={messagesFor("shop")}>${children}</AreaMessagesProvider>`;
    const check = (body: string) =>
      missing({ "src/app/(a)/layout.tsx": layout(body), "src/c.tsx": reads("Shop") }, "src/app/(a)/layout.tsx");
    expect(check(`<Shell header={<C />}>${provider("{children}")}</Shell>`)).toHaveLength(1);
    expect(check(provider("<Shell header={<C />}>{children}</Shell>"))).toEqual([]);
  });

  it("a namespace sent in part: a key of a group that is not sent is missing", () => {
    const files = (key: string) => ({
      "src/app/(a)/layout.tsx": layout("NextIntlClientProvider", "shop-form"),
      "src/app/(a)/page.tsx": `import { C } from "@/c"; export default C;`,
      "src/c.tsx": reads("Shop").replace('"a"', key),
    });
    expect(missing(files('"form.send"'), "src/app/(a)/page.tsx")).toEqual([]);
    expect(missing(files('"list.empty"'), "src/app/(a)/page.tsx")).toEqual([
      'src/app/(a)/page.tsx is not sent "Shop.list.empty", which src/c.tsx reads',
    ]);
    expect(missing(files("`list.${name}`"), "src/app/(a)/page.tsx")).toHaveLength(1);
  });

  it("follows a namespace export", () => {
    const files = { "src/all.ts": `export * as shop from "./shop";`, "src/shop/index.ts": `export { C } from "./c";`, "src/shop/c.tsx": reads("Shop") };
    expect(missing({ ...files, "src/app/page.tsx": `import { shop } from "@/all"; export default shop.C;` })).toHaveLength(1);
  });

  it("the global error page has no provider", () => {
    expect(missing({ "src/app/global-error.tsx": reads("Shared") }, "src/app/global-error.tsx")).toHaveLength(1);
  });

  it("refuses what it cannot read: a namespace that is no literal, a provider with other messages", () => {
    const page = (code: string) => ({ "src/app/page.tsx": `"use client"; import { useTranslations } from "next-intl"; ${code}` });
    expect(() => missing(page(`export default () => useTranslations(name);`))).toThrow(/literal/);
    expect(() => missing(page(`export default () => useTranslations();`))).toThrow(/literal/);
    expect(() => missing({ "src/app/page.tsx": `import * as intl from "next-intl"; export default 1;` })).toThrow(/by its name/);
    expect(() => missing({ "src/app/page.tsx": `import { useTranslations } from "use-intl"; export default 1;` })).toThrow(/next-intl/);
    const passedOn = { "src/app/page.tsx": `import { useTranslations } from "@/t"; export default 1;`, "src/t.ts": `export { useTranslations } from "next-intl";` };
    expect(() => missing(passedOn)).toThrow(/pass on/);
    expect(() => missing(page(`export { useTranslations };`))).toThrow(/only called/);
    expect(() => missing(page(`export const useT = useTranslations;`))).toThrow(/only called/);
    expect(() => missing({ "src/app/page.tsx": `export default () => <NextIntlClientProvider messages={en} />;` })).toThrow(/messagesFor/);
  });
});
