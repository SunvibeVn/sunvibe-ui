import { describe, expect, it, vi } from "vitest";

type FontOptions = { variable?: string; subsets?: string[] };

const fonts = vi.hoisted(() => ({ options: {} as Record<string, FontOptions> }));

// The root layout calls the font loaders when it loads: capture their options.
vi.mock("next/font/google", () => ({
  Geist: (options: FontOptions) => {
    fonts.options.Geist = options;
    return { variable: "geist-sans-variable", className: "geist-sans" };
  },
  Geist_Mono: (options: FontOptions) => {
    fonts.options.Geist_Mono = options;
    return { variable: "geist-mono-variable", className: "geist-mono" };
  },
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "vi" }));
vi.mock("@/features/auth/public", () => ({ SessionProvider: ({ children }: { children: unknown }) => children }));
vi.mock("@/features/lead-shared/session-sync", () => ({ DraftSessionSync: () => null }));

import { siteConfig } from "@/config/site";

import { metadata } from "./layout";

// Pins (design-system-foundation spec 6.4, U-10, U-11): the tab-title suffix and the share card keep "Sunvibe" (DSF-D2
// revised), and both fonts keep their variables and the latin subset.
describe("root layout metadata and fonts (pins)", () => {
  it("rootLayout_metadata_sunvibeSuffixAndSiteName", () => {
    expect(metadata.title).toEqual({ default: siteConfig.title, template: "%s | Sunvibe" });
    expect(metadata.description).toBe(siteConfig.description);
    expect(metadata.openGraph?.siteName).toBe("Sunvibe");
  });

  it("rootLayout_fonts_loadLatin", () => {
    expect(fonts.options.Geist?.variable).toBe("--font-geist-sans");
    expect(fonts.options.Geist_Mono?.variable).toBe("--font-geist-mono");
    expect(fonts.options.Geist?.subsets).toContain("latin");
    expect(fonts.options.Geist_Mono?.subsets).toContain("latin");
  });

  // BR-11, DSF-D7 (revised): every Vietnamese character renders in the standard font.
  it("rootLayout_fonts_loadVietnamese", () => {
    expect(fonts.options.Geist?.subsets).toContain("vietnamese");
    expect(fonts.options.Geist_Mono?.subsets).toContain("vietnamese");
  });
});
