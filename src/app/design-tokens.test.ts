import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const css = () => read("./globals.css");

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

describe("design tokens: the legacy palette (pin)", () => {
  it("designTokens_legacyPaletteKept", () => {
    const text = css();
    for (const declaration of LEGACY_PALETTE) expect(text).toContain(declaration);
    expect(text).toContain(LEGACY_GRADIENT);
  });
});
