import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const css = () => read("./globals.css");
const designDocument = () => read("../../docs/design-system.md");

// The legacy palette and the orange gradient of the remaining surfaces (auth, account, workspace; design-system-foundation
// spec 4.11 rule 4, U-35 to U-38): kept byte for byte by the 43Space change.
const LEGACY_PALETTE = ["--color-navy-950: #04052b;", "--color-navy-900: #0c0e45;", "--color-navy-800: #181b5c;"];
const LEGACY_GRADIENT = `@utility bg-brand-gradient {
  background-image: linear-gradient(
    135deg,
    #f3a738 0%,
    #d47000 45%,
    #9e4600 80%,
    #803800 100%
  );
}`;

describe("design tokens: the legacy palette kept for the workspace's owner looks", () => {
  it("designTokens_legacyPaletteKept", () => {
    const text = css();
    for (const declaration of LEGACY_PALETTE) expect(text).toContain(declaration);
    expect(text).toContain(LEGACY_GRADIENT);
  });
});

/** The text between two marker comments of the design document; empty when a marker is missing. */
function section(text: string, name: string) {
  const start = text.indexOf(`<!-- ${name}:start -->`);
  const end = text.indexOf(`<!-- ${name}:end -->`);
  return start >= 0 && end > start ? text.slice(start, end) : "";
}

/** Table rows of a markdown text, each as its trimmed cells. */
function rows(text: string) {
  return text
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .map((line) =>
      line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((cell) => cell.trim()),
    );
}

const CHECKED_TOKEN = /^--(color-[\w-]+|text-[\w-]+|radius-[\w-]+|shadow-[\w-]+|container-[\w-]+|font-[\w-]+|breakpoint-[\w-]+|spacing)$/;

/** Every checked token declared in an `@theme` block of the CSS (design-system-foundation spec 4.11 rule 1). */
function cssTokens(text: string) {
  const tokens = new Map<string, string>();
  for (const block of text.matchAll(/@theme[^{]*\{([^}]*)\}/g)) {
    for (const declaration of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      if (CHECKED_TOKEN.test(declaration[1])) tokens.set(declaration[1], declaration[2].trim());
    }
  }
  return tokens;
}

/** The token rows of the document: a backticked `--name` first cell and a backticked value second cell. */
function documentTokens(text: string) {
  const tokens = new Map<string, string>();
  for (const cells of rows(section(text, "tokens"))) {
    const name = /^`(--[\w-]+)`$/.exec(cells[0] ?? "");
    const value = /^`([^`]+)`$/.exec(cells[1] ?? "");
    if (name && value) tokens.set(name[1], value[1]);
  }
  return tokens;
}

const sameValue = (a: string, b: string) => (/^#[0-9a-f]+$/i.test(a) ? a.toLowerCase() === b.toLowerCase() : a === b);

/** WCAG 2.x relative luminance of a #rrggbb colour. */
function luminance(hex: string) {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const THRESHOLD: Record<string, number> = { text: 4.5, ui: 3, pair: 9 };

/** The contrast rows of the document: foreground, background, kind and the documented ratio. */
function contrastRows(text: string) {
  return rows(section(text, "contrast"))
    .filter((cells) => cells.length >= 4 && cells[2] in THRESHOLD)
    .map(([foreground, background, kind, ratio]) => ({
      foreground: foreground.replace(/`/g, ""),
      background: background.replace(/`/g, ""),
      kind,
      ratio,
    }));
}

/** The hex value of a colour token named without `--color-` (legacy `navy-950` included). */
function colour(tokens: Map<string, string>, name: string) {
  const value = tokens.get(`--color-${name}`);
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`no #rrggbb colour token --color-${name} in globals.css`);
  return value;
}

// The pairs of the V9-19 identity spec 5.4 (foreground, background, kind).
const SPEC_PAIRS = [
  ["ink", "page", "text"],
  ["ink", "surface", "text"],
  ["ink", "surface-muted", "text"],
  ["ink-muted", "page", "text"],
  ["ink-muted", "surface", "text"],
  ["ink-muted", "surface-muted", "text"],
  ["ink-inverse", "primary", "text"],
  ["ink-inverse", "primary-hover", "text"],
  ["ink-inverse", "primary-active", "text"],
  ["link", "page", "text"],
  ["link", "surface", "text"],
  ["disabled-ink", "disabled-surface", "text"],
  ["line-strong", "surface", "ui"],
  ["line-strong", "page", "ui"],
  ["line-strong", "surface-muted", "ui"],
  ["focus", "page", "ui"],
  ["focus", "surface", "ui"],
  ["focus", "surface-muted", "ui"],
  ["focus-inverse", "primary", "ui"],
  ["accent", "page", "ui"],
  ["accent", "surface", "ui"],
  ["focus", "surface", "pair"],
  ["error", "page", "text"],
  ["error", "surface", "text"],
  ["error", "error-surface", "text"],
  ["warning", "page", "text"],
  ["warning", "surface", "text"],
  ["warning", "warning-surface", "text"],
  ["success", "page", "text"],
  ["success", "surface", "text"],
  ["success", "success-surface", "text"],
  ["info", "page", "text"],
  ["info", "surface", "text"],
  ["info", "info-surface", "text"],
  ["ink", "error-surface", "text"],
  ["ink", "warning-surface", "text"],
  ["ink", "success-surface", "text"],
  ["ink", "info-surface", "text"],
  ["error", "surface", "ui"],
  ["primary", "surface", "ui"],
  ["ink-inverse", "navy-950", "text"],
  ["surface", "navy-950", "ui"],
] as const;

describe("design tokens: the document equals the CSS (spec 4.11)", () => {
  it("designTokens_documentMatchesCss", () => {
    const inCss = cssTokens(css());
    const inDocument = documentTokens(designDocument());
    expect(inCss.size).toBeGreaterThan(0);
    const missing = [...inCss].filter(([name, value]) => !inDocument.has(name) || !sameValue(inDocument.get(name)!, value));
    const extra = [...inDocument.keys()].filter((name) => !inCss.has(name));
    expect(missing.map(([name, value]) => `${name}: ${value}`)).toEqual([]);
    expect(extra).toEqual([]);
  });

  it("designTokens_ownerValuesExact", () => {
    // Owner 2026-12-19: V9-19 page, ink and primary colours and the prototype action gradient.
    const text = css();
    const tokens = cssTokens(text);
    expect(tokens.get("--color-page")).toBe("#F8F7F4");
    expect(tokens.get("--color-ink")).toBe("#171717");
    expect(tokens.get("--color-primary")).toBe("#171717");
    const utility = text.match(/@utility action-gradient\s*\{([^}]+)/)?.[1];
    expect(utility).toContain(`background:
    radial-gradient(ellipse 75% 140% at 4% -45%, #F1F9B4 0%, #C7E579 24%, #8CB946 43%, transparent 75%),
    radial-gradient(ellipse 80% 130% at 100% 155%, #EFF5AF 0%, #BCD66C 30%, #81AF43 50%, transparent 75%),
    linear-gradient(125deg, #6D973C 0%, #426D35 30%, #28552D 50%, #477A38 76%, #94B94C 100%);`);
  });

  it("designTokens_typeScaleMatchesPrototype", () => {
    const tokens = cssTokens(css());
    expect(Object.fromEntries(tokens)).toMatchObject({
      "--text-fine": "0.6875rem",
      "--text-footer": "0.75rem",
      "--text-meta": "0.8125rem",
      "--text-public": "0.875rem",
      "--text-button": "0.9375rem",
      "--text-price": "1.1875rem",
      "--text-card-title": "1.25rem",
      "--text-section": "1.375rem",
      "--text-hero": "clamp(1.125rem, 5.15vw, 1.5625rem)",
      "--text-hero-wide": "clamp(1.75rem, 3.1vw, 2.875rem)",
    });
  });

  it("designTokens_retiredTokensAbsent", () => {
    expect(css()).not.toMatch(/--color-(brand|brand-tint|ink-subtle|ink-inverse-muted|line-inverse)(?![\w-])/);
  });

  it("designTokens_contrastPairsMeetTheirThreshold", () => {
    const tokens = cssTokens(css());
    const documented = contrastRows(designDocument());
    const absent = SPEC_PAIRS.filter(
      ([foreground, background, kind]) =>
        !documented.some((row) => row.foreground === foreground && row.background === background && row.kind === kind),
    );
    expect(absent.map((pair) => pair.join(" | "))).toEqual([]);
    const failing = documented
      .map((row) => ({ ...row, computed: contrast(colour(tokens, row.foreground), colour(tokens, row.background)) }))
      .filter((row) => row.computed < THRESHOLD[row.kind]);
    expect(failing.map((row) => `${row.foreground} on ${row.background} (${row.kind}): ${row.computed.toFixed(2)}`)).toEqual(
      [],
    );
  });

  it("designTokens_documentedRatiosAreCurrent", () => {
    const tokens = cssTokens(css());
    const documented = contrastRows(designDocument());
    expect(documented.length).toBeGreaterThanOrEqual(SPEC_PAIRS.length);
    const stale = documented
      .map((row) => ({ ...row, computed: contrast(colour(tokens, row.foreground), colour(tokens, row.background)).toFixed(2) }))
      .filter((row) => row.ratio !== row.computed);
    expect(stale.map((row) => `${row.foreground} | ${row.background} | ${row.kind}: ${row.ratio} -> ${row.computed}`)).toEqual(
      [],
    );
  });

  it("designTokens_stickyPartsReserveScrollPadding", () => {
    // Spec 4.5 "Sticky parts": a focused element scrolled into view clears the sticky header and the test banner.
    const text = css();
    expect(text).toMatch(/html:has\(\[data-site-header\]\)\s*\{\s*scroll-padding-top:\s*var\(--site-header-height\);?\s*\}/);
    expect(text).toMatch(/html:has\(\[data-test-environment-notice\]\)\s*\{\s*scroll-padding-bottom:\s*6rem;?\s*\}/);
  });

  it("designTokens_workspaceBarsReserveScrollPadding", () => {
    // SV-422. After the public rule, whose header a route left behind may still hold: on equal weight the later one wins.
    const text = css();
    const bar = text.search(/html\[data-workspace-bar\]\s*\{\s*scroll-padding-top:\s*max\(4\.5rem, var\(--notice-end, 0px\)\);?\s*\}/);
    const groups = text.search(/@media \(width < 48rem\)\s*\{\s*html\[data-checklist-groups\]\s*\{\s*scroll-padding-top:\s*max\(9rem, var\(--notice-end, 0px\)\);?\s*\}\s*\}/);
    expect(bar).toBeGreaterThan(text.indexOf("html:has([data-site-header])"));
    expect(groups).toBeGreaterThan(bar);
    // A very low window reserves next to nothing, on equal weight again: after all of them.
    const low = text.search(/@media \(height <= 20rem\)\s*\{[^@]*html\[data-checklist-groups\]\s*\{\s*scroll-padding-block:\s*0\.5rem;/);
    expect(low).toBeGreaterThan(groups);
  });
});

const SRC = new URL("../", import.meta.url);
const isTestFile = (file: string) => /\.(test\.tsx?|test-support\.ts)$/.test(file);

/** The `.ts` and `.tsx` source files under a folder of `src`, tests left out, as paths relative to `src`. */
function sourceFiles(folder: string, extensions = /\.tsx?$/): string[] {
  const start = new URL(folder.endsWith("/") ? folder : `${folder}/`, SRC);
  if (!existsSync(start)) return [];
  return readdirSync(start).flatMap((name) => {
    const relative = `${folder.replace(/\/$/, "")}/${name}`;
    if (statSync(new URL(name, start)).isDirectory()) return sourceFiles(relative, extensions);
    return extensions.test(name) && !isTestFile(name) ? [relative] : [];
  });
}

const readSource = (relative: string) => readFileSync(new URL(relative, SRC), "utf8");

// Rule 9 of spec 4.11 (DSF-S17, DSF-S23): folders whose screens are all in the workspace, and folders that also render
// account pages, the public header or the root layout.
const WORKSPACE_ONLY_FOLDERS = ["app/(workspace)", "features/owner-leads", "features/surveys", "features/listing-publish"];
const MIXED_FOLDERS = [
  "features/brokerage-agreement",
  "features/inventory-intake",
  "features/workspace",
  "features/lead-shared",
];

describe("design tokens: the workspace tabs (spec 4.11 rule 9)", () => {
  it("designTokens_workspaceTabsKeepTheOwnerLook", () => {
    const tabsOf = (folders: string[]) =>
      folders.flatMap((folder) =>
        sourceFiles(folder, /\.tsx$/).flatMap((file) =>
          Array.from(readSource(file).matchAll(/<Tabs\b[\s\S]*?\/>/g), (match) => ({ file, element: match[0] })),
        ),
      );
    const workspaceOnly = tabsOf(WORKSPACE_ONLY_FOLDERS);
    const mixed = tabsOf(MIXED_FOLDERS);
    expect(workspaceOnly.length + mixed.length).toBeGreaterThan(0);
    expect(workspaceOnly.filter((tabs) => !/\svariant="workspace"/.test(tabs.element)).map((tabs) => tabs.file)).toEqual([]);
    expect(mixed.filter((tabs) => !/\svariant=/.test(tabs.element)).map((tabs) => tabs.file)).toEqual([]);
  });
});

// The surfaces normalized in full (spec 4.9, 4.11 rule 5): their .ts and .tsx files, tests left out.
const NORMALIZED_FOLDERS = [
  "components/ui",
  "components/layout",
  "components/brand",
  "components/map",
  "features/marketing",
  "features/owner-intake/components",
  "features/listing-detail",
  "features/listing-search",
  "app/(marketing)",
  "app/(public-listing)",
];
const NORMALIZED_FILES = ["app/not-found.tsx", "app/error.tsx", "app/global-error.tsx"];
const normalizedSurfaceFiles = () => [...NORMALIZED_FOLDERS.flatMap((folder) => sourceFiles(folder)), ...NORMALIZED_FILES];

/** Every line of the normalized surfaces that a pattern matches, as `file:line`. */
function linesMatching(pattern: RegExp) {
  return normalizedSurfaceFiles().flatMap((file) =>
    readSource(file)
      .split(/\r?\n/)
      .flatMap((line, index) => (pattern.test(line) ? [`${file}:${index + 1}`] : [])),
  );
}

// Rule 5 of spec 4.11: one pattern per item. A colour is found by its own name, whatever stands before it, so a side
// (`border-t-`), an offset (`ring-offset-`) or a `var(--color-...)` hides none (SV-349; PLAN-D9 listed the prefixes).
const PALETTE =
  /-(slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|navy)-\d{2,3}/;
// Not the weight `font-black` and not a file name such as `logo-white.png`.
const WHITE_OR_BLACK = /(?<!\bfont)-(white|black)(?![\w.-])|\[(color:)?(white|black)\]/;
const ARBITRARY_COLOUR = /\[[^\]\s"']*(#[0-9A-Fa-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|color)\()/;
const RULE_5 = [
  { name: "palette", pattern: PALETTE },
  { name: "navy-", pattern: /navy-/ },
  { name: "bg-brand-gradient", pattern: /bg-brand-gradient/ },
  { name: "white or black", pattern: WHITE_OR_BLACK },
  { name: "arbitrary colour", pattern: ARBITRARY_COLOUR },
];
// The one exception: the workspace variant of Tabs keeps the owner's violet current tab (BR-14, DSF-D19).
const TABS_EXCEPTION = { file: "components/ui/tabs.tsx", classes: ["border-violet-600", "text-violet-700"] };

/** The items of rule 5 that a line breaks. */
const brokenItems = (line: string) => RULE_5.filter(({ pattern }) => pattern.test(line)).map(({ name }) => name);

describe("design tokens: the normalized surfaces use tokens only (spec 4.11 rule 5)", () => {
  // The files hold none of these today, so only this list shows that the patterns find them (SV-349).
  it.each([
    ["palette", "bg-slate-50"],
    ["palette", "hover:text-violet-700/80"],
    ["palette", "border-t-slate-200"],
    ["palette", "ring-offset-gray-100"],
    ["palette", "inset-ring-red-500"],
    ["palette", "caret-blue-600"],
    ["palette", "drop-shadow-indigo-500"],
    ["palette", "bg-taupe-200"],
    ["palette", "bg-(--color-slate-50)"],
    ["palette", "bg-[var(--color-slate-50)]"],
    ["white or black", "bg-white/50"],
    ["white or black", "border-b-white"],
    ["white or black", "ring-offset-white"],
    ["white or black", "caret-black"],
    ["white or black", "bg-[white]"],
    ["white or black", "[color:black]"],
    ["arbitrary colour", "bg-[#fff]"],
    ["arbitrary colour", "shadow-[0_1px_2px_rgba(0,0,0,0.5)]"],
    ["arbitrary colour", "bg-[oklch(0.7_0.1_120)]"],
    ["arbitrary colour", "bg-[hsla(0_0%_0%_/_0.5)]"],
    ["arbitrary colour", "bg-[oklab(0.7_0.1_0.1)]"],
    ["arbitrary colour", "bg-[lab(50%_40_60)]"],
    ["arbitrary colour", "bg-[lch(50%_70_60)]"],
    ["arbitrary colour", "[color:hwb(120_0%_0%)]"],
    ["bg-brand-gradient", "bg-brand-gradient"],
    ["arbitrary colour", "bg-[linear-gradient(90deg,color(display-p3_1_0_0),transparent)]"],
  ])("designTokens_rule5_finds_%s: %s", (name, className) => {
    expect(brokenItems(`<p className="p-4 ${className} rounded-card">`)).toEqual([name]);
  });

  it("designTokens_rule5_findsNavy_asAPaletteColourAndByItsName", () => {
    expect(brokenItems('"bg-navy-950"')).toEqual(["palette", "navy-"]);
    expect(brokenItems('"var(--navy-deep)"')).toEqual(["navy-"]);
  });

  it.each([
    "bg-surface text-ink border-t-line-subtle",
    "font-black",
    "/images/brand/43space-logo-white.png",
    "drop-shadow-[0_1px_2px_color-mix(in_srgb,var(--color-ink)_50%,transparent)]",
  ])("designTokens_rule5_letsThrough: %s", (text) => {
    expect(brokenItems(`"${text}"`)).toEqual([]);
  });

  it("designTokens_normalizedSurfacesUseTokensOnly", () => {
    const found = normalizedSurfaceFiles().flatMap((file) =>
      readSource(file)
        .split(/\r?\n/)
        .flatMap((line, index) => {
          const checked =
            file === TABS_EXCEPTION.file
              ? TABS_EXCEPTION.classes.reduce((text, allowed) => text.split(allowed).join(""), line)
              : line;
          return RULE_5.filter(({ pattern }) => pattern.test(checked)).map(
            ({ name }) => `${file}:${index + 1} (${name})`,
          );
        }),
    );
    expect(found).toEqual([]);
  });
});

// Public source and the one workspace variant allowed in a shared component (V9-19 spec AC-A2).
const V919_PUBLIC_FOLDERS = [
  "app/(marketing)",
  "app/(public-listing)",
  "features/marketing",
  "features/listing-search",
  "features/listing-detail",
  "features/owner-intake",
  "components",
];
const V919_PUBLIC_FILES = [
  "features/auth/components/user-menu.tsx",
  "features/auth/components/user-menu-panel.tsx",
  "features/workspace/components/workspace-link.tsx",
];
// Part A2, the auth and account screens (V9-19 spec 5.6, AC-A2): they also hold no raw hex colour in an attribute or style.
const V919_PART_A2_FOLDERS = ["app/(auth)", "app/(onboarding)", "app/(platform)", "features/auth"];
// The inventory-intake components that /account and /account/property-confirmations render: every component reached by
// the relative imports of the account entry (inventory-intake/client.ts), so a shared staff component pulled in later
// joins the check.
const INTAKE_COMPONENTS = "features/inventory-intake/components";
function accountIntakeComponents() {
  const found = new Set<string>();
  const visit = (name: string) => {
    const file = [`${INTAKE_COMPONENTS}/${name}.tsx`, `${INTAKE_COMPONENTS}/${name}.ts`].find((candidate) => existsSync(new URL(candidate, SRC)));
    if (!file || found.has(file)) return;
    found.add(file);
    for (const match of readSource(file).matchAll(/from "\.\/([\w-]+)"/g)) visit(match[1]);
  };
  for (const match of readSource("features/inventory-intake/client.ts").matchAll(/from "\.\/components\/([\w-]+)"/g)) visit(match[1]);
  return [...found].sort();
}
const V919_PART_A2_FILES = ["features/workspace/components/workspace-account-card.tsx", ...accountIntakeComponents()];
const V919_RAW_HEX = /"#[0-9a-fA-F]{3,8}"/;
const V919_RETIRED_COLOUR_CLASSES = [
  /\b(bg|text|border|ring|outline|fill|stroke|from|via|to|divide|placeholder|decoration)-(brand|brand-tint|ink-subtle|ink-inverse-muted|line-inverse)(?![\w-])/,
  /-(navy|orange|amber|cyan|sky|slate|indigo|violet|purple|emerald|rose|red|green|blue|gray)-\d{2,3}\b/,
  /bg-brand-gradient/,
  /\b(text|bg|border|outline)-white(?![\w-])/,
  /-\[#/,
];

describe("design tokens: the V9-19 public surfaces", () => {
  it("designTokens_publicFilesUseV919TokensOnly", () => {
    const partA2Folders = V919_PART_A2_FOLDERS.map((folder) => sourceFiles(folder, /\.(tsx?|css)$/));
    for (const [index, files] of partA2Folders.entries()) expect(files.length, V919_PART_A2_FOLDERS[index]).toBeGreaterThan(0);
    expect(V919_PART_A2_FILES).toEqual(expect.arrayContaining([
      `${INTAKE_COMPONENTS}/confirmation-flow.tsx`,
      `${INTAKE_COMPONENTS}/confirmation-facts.tsx`,
      `${INTAKE_COMPONENTS}/confirmations-account-card.tsx`,
    ]));
    const partA2 = new Set([...partA2Folders.flat(), ...V919_PART_A2_FILES]);
    const files = [...V919_PUBLIC_FOLDERS.flatMap((folder) => sourceFiles(folder, /\.(tsx?|css)$/)), ...V919_PUBLIC_FILES, ...partA2];
    const matches = files.flatMap((file) =>
      readSource(file).split(/\r?\n/).flatMap((line, index) => {
        const source = file === TABS_EXCEPTION.file && /^\s*workspace:/.test(line)
          ? TABS_EXCEPTION.classes.reduce((text, allowed) => text.replace(allowed, ""), line)
          : line;
        const patterns = partA2.has(file) ? [...V919_RETIRED_COLOUR_CLASSES, V919_RAW_HEX] : V919_RETIRED_COLOUR_CLASSES;
        return patterns.some((pattern) => pattern.test(source)) ? [`${file}:${index + 1}: ${source.trim()}`] : [];
      }),
    );
    expect(matches).toEqual([]);
  });
});

// With a group's name (`group-hover/card:`), another variant after it, `!`, or the property written out in brackets.
const MOVES_ON_HOVER =
  /hover(?:\/[\w-]+)?:(?:[^\s"'`:]+:)*!?(?:-?(?:translate|scale|rotate)-|transform-[[(]|\[(?:transform|translate|scale|rotate):)/;

describe("design tokens: nothing moves on hover (spec 4.11 rule 10)", () => {
  it("designTokens_nothingMovesOnHover", () => {
    // BR-6, spec 4.4: no lift, translate, scale or rotation on hover, hover: and group-hover: alike. A translate without
    // a hover variant (the location icon's -translate-y-1/2) is no motion.
    expect(linesMatching(MOVES_ON_HOVER)).toEqual([]);
  });

  // As for rule 5: no file holds one today (SV-349).
  it.each([
    "hover:-translate-y-1",
    "group-hover:scale-105",
    "group-hover/card:translate-x-1",
    "peer-hover/field:rotate-3",
    "hover:md:-translate-y-1",
    "hover:[&_svg]:translate-x-1",
    "hover:!scale-105",
    "hover:[transform:translateY(-2px)]",
    "group-hover:[scale:1.05]",
    "hover:transform-[translateY(-2px)]",
  ])("designTokens_rule10_finds: %s", (className) => {
    expect(`<p className="p-4 ${className} rounded-card">`).toMatch(MOVES_ON_HOVER);
  });

  it.each(["-translate-y-1/2 hover:text-ink", "hover:bg-surface-muted scale-105", "group-hover/card:underline rotate-3", "hover:transform-none"])(
    "designTokens_rule10_letsThrough: %s",
    (classes) => {
      expect(`<p className="${classes}">`).not.toMatch(MOVES_ON_HOVER);
    },
  );
});

describe("design tokens: allowed logo tones and assets (V9-19 spec 4.3)", () => {
  it("designTokens_logoImageCallersListed", () => {
    const callers = (tone: "image" | "light" | "brand") => sourceFiles(".")
      .filter((file) => new RegExp(`<Logo\\s[^>]*tone="${tone}"`).test(readSource(file)))
      .map((file) => file.replace(/^\.\//, ""))
      .sort();

    expect(callers("image")).toEqual([
      "components/layout/not-found-panel.tsx",
      "components/layout/route-site-error-panel.tsx",
      "components/layout/site-footer.tsx",
      "components/layout/site-header.tsx",
      "features/auth/components/auth-shell.tsx",
    ]);
    expect(callers("light")).toEqual([]);
    expect(callers("brand")).toEqual([]);
  });

  it("designTokens_logoFileIsTheOwnersCopy", () => {
    const assets = [
      ["43space-logo-white.png", "69bb346f2f14842eaef47c7fcf27810ce81c8d248c6f5993d4e0f39c03d30e6f"],
      ["43space-logo-dark.png", "9765176396dcd60b5a0a5d3f2e66d0206d72c6af05e681ec2c582aac9569bd7e"],
    ];
    for (const [file, sha256] of assets) {
      const bytes = readFileSync(new URL(`../../public/images/brand/${file}`, import.meta.url));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
      expect(designDocument()).toContain(sha256);
    }
  });
});

const escapeSelector = (candidate: string) => `.${candidate.replace(/([:!.\[\]\/])/g, "\\$1")}`;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The position of a class's rule in Tailwind's output; -1 when Tailwind wrote none for it. */
function rulePosition(output: string, candidate: string) {
  const match = new RegExp(`${escapeRegExp(escapeSelector(candidate))}(?=[\\s{:,])`).exec(output);
  return match ? match.index : -1;
}

// Spec 4.6 "Caller classes", 4.11 rule 11: the decided outcome of a caller's class against a shared component's class.
const ORDERED_PAIRS = [
  ["bg-slate-50", "read-only:bg-surface-muted"],
  ["bg-surface", "read-only:bg-surface-muted"],
  ["text-slate-500", "read-only:text-ink-muted"],
  ["text-ink", "read-only:text-ink-muted"],
  ["read-only:bg-surface-muted", "disabled:bg-disabled-surface"],
  ["read-only:text-ink-muted", "disabled:text-disabled-ink"],
  ["hover:bg-surface-muted", "disabled:bg-disabled-surface"],
  ["inline-flex", "max-sm:hidden"],
] as const;
const IMPORTANT = ["px-4!", "py-2!", "px-7!", "py-3.5!", "text-base!", "px-8!", "sm:px-0!", "py-1.5!"];

describe("design tokens: caller classes resolve as decided (spec 4.11 rule 11)", () => {
  it("designTokens_overridesResolveAsDecided", async () => {
    const tailwindIndex = readFileSync(new URL("../../node_modules/tailwindcss/index.css", import.meta.url), "utf8");
    const compiler = await compile(css(), {
      base: "/",
      loadStylesheet: async (id, base) => {
        if (id !== "tailwindcss") throw new Error(`unexpected stylesheet ${id}`);
        return { path: "node_modules/tailwindcss/index.css", base, content: tailwindIndex };
      },
    });
    const candidates = [...new Set([...ORDERED_PAIRS.flat(), ...IMPORTANT])];
    const output = compiler.build(candidates);

    const missing = candidates.filter((candidate) => rulePosition(output, candidate) < 0);
    expect(missing).toEqual([]);
    const misordered = ORDERED_PAIRS.filter(([first, second]) => rulePosition(output, first) >= rulePosition(output, second));
    expect(misordered.map(([first, second]) => `${first} before ${second}`)).toEqual([]);
    const notImportant = IMPORTANT.filter((candidate) => {
      const start = rulePosition(output, candidate);
      return !output.slice(start, output.indexOf("}", start)).includes("!important");
    });
    expect(notImportant).toEqual([]);
  });
});
