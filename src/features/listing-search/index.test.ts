import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// What each entry of the feature brings to a route (listing-search E07-S8, E07S8-P3's restriction: no form module but
// the home form's reaches `/`). A route loads every client component its imports reach, so the server entry reaches no
// search page form (the route takes them from client.ts) and the listing pages' not-found answers import no entry of
// the feature.
const FEATURE = path.dirname(fileURLToPath(import.meta.url));
const APP_GROUP = path.join(FEATURE, "..", "..", "app", "(public-listing)");

const sourceOf = (file: string) => readFileSync(path.join(FEATURE, file), "utf8");

/**
 * Every module of the feature that `entry` reaches through value imports and re-exports (type-only ones are erased),
 * without passing through `skipped`.
 */
function reached(entry: string, skipped?: string): string[] {
  const found = new Set<string>();
  const visit = (file: string) => {
    if (found.has(file) || file === skipped) return;
    found.add(file);
    for (const match of sourceOf(file).matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?\sfrom\s+"(\.{1,2}\/[^"]+)"/gm)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]));
      const next = [`${target}.ts`, `${target}.tsx`].find((candidate) => existsSync(path.join(FEATURE, candidate)));
      if (next) visit(next);
    }
  };
  visit(entry);
  return [...found];
}

const clientModules = (files: string[]) => files.filter((file) => /^\s*"use client"/.test(sourceOf(file))).sort();

describe("the listing-search entries", () => {
  it("listingSearchEntries_serverEntryReachesNoSearchForm", () => {
    const fromIndex = reached("index.ts");
    expect(fromIndex).toEqual(expect.arrayContaining(["components/search-page-section.tsx", "lib/search-page.server.ts"]));
    // The client modules of the server entry are the home page's (listing-search E07-S9 spec 6.1): the provider of the
    // steps and its context, the home form, and the block's panel, summary, sort, clear and page parts. zod comes only
    // with the steps, through the home values' schema, never with the search page's (E07S8-P3).
    const homeBlock = [
      "components/home-clear-form.tsx",
      "components/home-listings-panel.tsx",
      "components/home-page-list.tsx",
      "components/home-search-context.tsx",
    ];
    const steps = ["components/home-search-provider.tsx", "components/home-sort-form.tsx", "components/home-summary-provider.tsx"];
    expect(clientModules(fromIndex)).toEqual([...homeBlock, "components/home-search-form.tsx", ...steps]);
    expect(fromIndex.filter((file) => file.startsWith("schemas/"))).toEqual(["schemas/home-search.schema.ts"]);
    const withoutTheHomePanel = reached("index.ts", "components/home-search-panel.tsx");
    expect(withoutTheHomePanel.filter((file) => file.startsWith("schemas/"))).toEqual(["schemas/home-search.schema.ts"]);
    expect(clientModules(withoutTheHomePanel)).toEqual([...homeBlock, ...steps]);
  });

  it("listingSearchEntries_clientEntryHoldsTheSearchForms", () => {
    expect(clientModules(reached("client.ts"))).toEqual([
      "components/search-filter-form.tsx",
      "components/search-sort-form.tsx",
      "components/search-target-context.tsx",
      "components/search-target-provider.tsx",
    ]);
  });

  it("listingSearchEntries_notFoundAnswersImportNoEntry", () => {
    for (const file of ["properties/[slug]/not-found.tsx", "rentals/not-found.tsx", "for-sale/not-found.tsx"]) {
      expect(readFileSync(path.join(APP_GROUP, file), "utf8"), file).not.toContain("@/features/listing-search");
    }
  });
});
