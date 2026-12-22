import { describe, expect, it, vi } from "vitest";

type FontOptions = { variable?: string; subsets?: string[] };

const fonts = vi.hoisted(() => ({ options: {} as Record<string, FontOptions> }));

// The root layout calls the font loaders when it loads: capture their options.
vi.mock("next/font/google", () => ({
  Noto_Sans: (options: FontOptions) => {
    fonts.options.Noto_Sans = options;
    return { variable: "noto-sans-variable", className: "noto-sans" };
  },
  Noto_Serif: (options: FontOptions) => {
    fonts.options.Noto_Serif = options;
    return { variable: "noto-serif-variable", className: "noto-serif" };
  },
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "vi" }));
vi.mock("@/features/auth/public", () => ({ SessionProvider: ({ children }: { children: unknown }) => children }));
vi.mock("@/features/lead-shared/session-sync", () => ({ DraftSessionSync: () => null }));

import { siteConfig } from "@/config/site";

import RootLayout, { metadata } from "./layout";

// Pins (design-system-foundation spec 6.4, U-10, U-11): the tab-title suffix and the share card say "43space" (owner
// decision 2026-12-13, D11-12), and both fonts keep their variables and the latin subset.
describe("root layout metadata and fonts (pins)", () => {
  it("rootLayout_metadata_43spaceSuffixAndSiteName", () => {
    expect(metadata.title).toEqual({ default: siteConfig.title, template: "%s | 43space" });
    expect(metadata.description).toBe(siteConfig.description);
    expect(metadata.openGraph?.siteName).toBe("43space");
  });

  it("rootLayout_loadsNotoFonts", async () => {
    const element = await RootLayout({ children: null, params: Promise.resolve({}) });

    const classes = element.props.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["noto-sans-variable", "noto-serif-variable"]));
    expect(classes.join(" ")).not.toContain("geist");
  });

  it("rootLayout_fonts_loadLatin", () => {
    expect(fonts.options.Noto_Sans?.variable).toBe("--font-noto-sans");
    expect(fonts.options.Noto_Serif?.variable).toBe("--font-noto-serif");
    expect(fonts.options.Noto_Sans?.subsets).toContain("latin");
    expect(fonts.options.Noto_Serif?.subsets).toContain("latin");
  });

  // BR-11, DSF-D7 (revised): every Vietnamese character renders in the standard font.
  it("rootLayout_fonts_loadVietnamese", () => {
    expect(fonts.options.Noto_Sans?.subsets).toContain("vietnamese");
    expect(fonts.options.Noto_Serif?.subsets).toContain("vietnamese");
  });
});
