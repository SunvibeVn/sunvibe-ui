import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import vi from "@/i18n/messages/vi.json";

// Every text a visitor or a staff member reads says "43space" (owner decision 2026-12-13, spelling 2026-12-19; SV-369),
// and no text promises an AI feature or a service that does not exist (SV-011, D11-13). This reads the messages, the
// string literals and JSX text of src, and the alt texts of the share images; comments are not read.

const SRC = fileURLToPath(new URL("..", import.meta.url));

/**
 * The old name as a word of a text. Not the domain `sunvibe.vn` or an address at it, and not an identifier: a part of
 * a longer word (`introducedBySunvibe`, `SUNVIBE_CHANNELS`), of a message key (`stop.sunvibe`) or of a header (`X-Sunvibe-`).
 */
const OLD_NAME = /(?<![\w@.-])sunvibe(?!\w|\.vn\b)/i;

/** The name written another way, such as "43Space" or "43 space": it is "43space" at the start of a sentence too. */
const misspelt = (text: string): boolean => (text.match(/\b43[ -]?space\b/gi) ?? []).some((name) => name !== "43space");

/** Promises the auth screens and the old home page made, in the words they used and their nearest Vietnamese ones. */
const PROMISES = [
  /\bAI\b/,
  /artificial intelligence|trí tuệ nhân tạo/i,
  /matchmak/i,
  /\bassistant\b|trợ lý/i,
  /24\/7/,
  /digital leas|rent tracking|background check/i,
];

type Text = { where: string; text: string };
type Allowed = { where: string | RegExp; reason: string };

/** Texts that may keep the old name. An entry with an exact place must still be needed; remove it once the text changes. */
const ALLOWED_OLD_NAME: Allowed[] = [
  { where: "vi.json OwnerIntake.consent.notice", reason: "consent text: unchanged until the owner confirms it" },
  { where: "vi.json OwnerIntake.errors.fields.consent.invalid", reason: "restates the consent text above" },
  { where: "vi.json OwnerIntake.errors.fields.consent.accepted.invalid", reason: "restates the consent text above" },
  { where: "config/site.ts: SunVibe", reason: "the legal company name: unchanged until the owner confirms it" },
  { where: /^en\.json BrokerageAgreement\./, reason: "brokerage-* texts: Autoflow's queue changes them (SV-369)" },
  { where: /^(?:en|vi)\.json Listing\w*\./, reason: "listing-* texts: Autoflow's queue changes them (SV-369)" },
];

function messageTexts(file: string, node: unknown, key = ""): Text[] {
  if (typeof node === "string") return [{ where: `${file} ${key}`, text: node }];
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([name, child]) => messageTexts(file, child, key === "" ? name : `${key}.${name}`));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return full === path.join(SRC, "api", "generated") ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.(?:test|test-support)\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** The string literals, template parts and JSX text of a source file. */
function literalTexts(name: string, source: string): Text[] {
  const texts: Text[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      const text = node.text.replace(/\s+/g, " ").trim();
      if (text !== "") texts.push({ where: `${name}: ${text}`, text });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return texts;
}

const relative = (file: string): string => path.relative(SRC, file).replaceAll("\\", "/");

const messages = [...messageTexts("vi.json", vi), ...messageTexts("en.json", en)];
const literals = sourceFiles(SRC).flatMap((file) => literalTexts(relative(file), readFileSync(file, "utf8")));
const altTexts = ["opengraph-image.alt.txt", "twitter-image.alt.txt"].map((name) => ({
  where: `app/${name}`,
  text: readFileSync(path.join(SRC, "app", name), "utf8"),
}));
const allTexts: Text[] = [...messages, ...literals, ...altTexts];

const matches = (allowed: Allowed, { where }: Text): boolean =>
  typeof allowed.where === "string" ? allowed.where === where : allowed.where.test(where);

describe("the name and the promises people read (SV-369, SV-011)", () => {
  it("texts_neverSayTheOldName: outside the allow list", () => {
    const offenders = allTexts
      .filter(({ text }) => OLD_NAME.test(text))
      .filter((text) => !ALLOWED_OLD_NAME.some((allowed) => matches(allowed, text)));
    expect(offenders).toEqual([]);
  });

  it("texts_spellTheName43space", () => {
    expect(allTexts.filter(({ text }) => misspelt(text))).toEqual([]);
  });

  it("texts_neverPromiseWhatDoesNotExist", () => {
    expect(allTexts.filter(({ text }) => PROMISES.some((promise) => promise.test(text)))).toEqual([]);
  });

  it("allowList_hasNoStaleExactEntry", () => {
    const stale = ALLOWED_OLD_NAME.filter(({ where }) => typeof where === "string").filter(
      (allowed) => !allTexts.some((text) => OLD_NAME.test(text.text) && matches(allowed, text)),
    );
    expect(stale).toEqual([]);
  });

  // The scan proves something only if it reads the places where the texts are.
  it("scan_readsLiteralsTemplatesAndJsx_notComments", () => {
    const source = '// Sunvibe A\nconst a = "Sunvibe B"; const b = `Sunvibe C ${a} Sunvibe D`; const c = <p title="Sunvibe E">Sunvibe F</p>;';
    expect(literalTexts("sample.tsx", source).map(({ text }) => text)).toEqual([
      "Sunvibe B",
      "Sunvibe C",
      "Sunvibe D",
      "Sunvibe E",
      "Sunvibe F",
    ]);
    expect(messages.length).toBeGreaterThan(1000);
    expect(literals.some(({ where }) => where.startsWith("features/auth/components/"))).toBe(true);
  });

  it("oldName_isAWordOfAText_notADomainOrAnIdentifier", () => {
    for (const text of ["Sunvibe", "New to Sunvibe?", "contact Sunvibe.", "Sunvibe's decision", "sunvibe-checklist-1.jpg", "© SunVibe"]) {
      expect(text).toMatch(OLD_NAME);
    }
    for (const text of ["https://www.sunvibe.vn", "admin@sunvibe.vn", "cookies for sunvibe.vn in", "introducedBySunvibe", "SUNVIBE_CHANNELS", "stop.sunvibe", "X-Sunvibe-Service-Key"]) {
      expect(text).not.toMatch(OLD_NAME);
    }
  });

  it("misspelt_isAnyOtherWritingOfTheName", () => {
    expect(["Gọi 43Space", "43 space", "43SPACE", "43space and 43Space"].filter(misspelt)).toHaveLength(4);
    expect(["43space", "43space's", "/images/brand/43space-logo-dark.png"].filter(misspelt)).toEqual([]);
  });
});
