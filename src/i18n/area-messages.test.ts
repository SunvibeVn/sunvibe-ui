import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { messagesFor, type MessageArea } from "./area-messages.server";
import { createNamespaceReader, isRenderedFile, providerOf } from "./client-namespaces.test-support";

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
const sentMessages = (area: string): object => messagesFor(area as MessageArea);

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

  // Red here: the namespace is named in src/i18n/area-messages.server.ts as one this area does not read. Add it to the
  // area there, or take it off the list so that every page gets it.
  it.each(rendered)("%s", (file) => {
    expect(reader.missingIn(file, sentMessages)).toEqual([]);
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

  it("only the layouts, one page and AreaMessagesProvider hold a provider", () => {
    const holders = sources.filter((file) => /<(?:NextIntlClientProvider|AreaMessagesProvider)\b/.test(readFile(file) ?? ""));
    const outside = holders.filter((file) => !isRenderedFile(file));
    expect(outside).toEqual(["src/components/layout/area-messages-provider.tsx"]);
    for (const file of holders.filter(isRenderedFile)) expect(() => providerOf(file, readFile(file) ?? "")).not.toThrow();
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

  it("messagesFor_workspace_leavesOutThePublicSiteTexts", () => {
    const names = Object.keys(messagesFor("workspace"));
    expect(names).toEqual(expect.arrayContaining(["Session", "Workspace", "OwnerLeads", "ListingPublish"]));
    for (const name of ["SiteFooter", "NotFound", "SiteError", "TestEnvironment"]) expect(names, name).not.toContain(name);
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
  const areas: Record<string, object> = { root: { Shared: {} }, shop: { Shop: { form: {} } }, staff: { Staff: {} } };
  const reads = (namespace: string) => `"use client";
import { useTranslations } from "next-intl";
export function C() { return useTranslations("${namespace}")("a"); }`;

  const missing = (files: Record<string, string>, entry = "src/app/page.tsx") =>
    createNamespaceReader((file) => ({ "src/app/layout.tsx": LAYOUT, ...files })[file]).missingIn(entry, (area) => areas[area]);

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
    const layout = (provider: string, area: string) => `export default () => <${provider} messages={messagesFor("${area}")} />;`;
    const page = `import { C } from "@/c"; import { S } from "@/s"; export default 1;`;
    const files = { "src/app/(a)/b/page.tsx": page, "src/c.tsx": reads("Shop.form"), "src/s.tsx": reads("Shared").replace("C()", "S()") };
    const entry = "src/app/(a)/b/page.tsx";
    expect(missing({ ...files, "src/app/(a)/layout.tsx": layout("AreaMessagesProvider", "shop") }, entry)).toEqual([]);
    expect(missing({ ...files, "src/app/(a)/layout.tsx": layout("NextIntlClientProvider", "shop") }, entry)).toHaveLength(1);
    expect(missing({ ...files, "src/app/(a)/layout.tsx": layout("NextIntlClientProvider", "staff") }, entry)).toHaveLength(2);
  });

  it("the global error page has no provider", () => {
    expect(missing({ "src/app/global-error.tsx": reads("Shared") }, "src/app/global-error.tsx")).toHaveLength(1);
  });

  it("refuses what it cannot read: a namespace that is no literal, a provider with other messages", () => {
    const page = (code: string) => ({ "src/app/page.tsx": `"use client"; import { useTranslations } from "next-intl"; ${code}` });
    expect(() => missing(page(`export default () => useTranslations(name);`))).toThrow(/literal/);
    expect(() => missing(page(`export default () => useTranslations();`))).toThrow(/literal/);
    expect(() => missing({ "src/app/page.tsx": `import * as intl from "next-intl"; export default 1;` })).toThrow(/by its name/);
    expect(() => missing({ "src/app/page.tsx": `export default () => <NextIntlClientProvider messages={en} />;` })).toThrow(/messagesFor/);
  });
});
