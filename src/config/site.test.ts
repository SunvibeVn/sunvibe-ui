import { afterEach, describe, expect, it, vi } from "vitest";

/** siteConfig reads NEXT_PUBLIC_SITE_URL when the module loads, so each case loads it again. */
async function loadSiteConfig() {
  vi.resetModules();
  return (await import("./site")).siteConfig;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("siteConfig title, description and locale", () => {
  // [DEL-5] D-AI-1 (W32/W33 plan, Task G3, Claude, 2026-11-07): the field and the audience only; no capability, city,
  // price or legal status (SV-011, SV-180). Interim until the marketing-launch brief replaces it.
  it("titleDescriptionLocale_areTheVietnameseValuesOfDAi1", async () => {
    const site = await loadSiteConfig();
    expect(site.title).toBe("43space | Thuê và cho thuê bất động sản");
    expect(site.description).toBe(
      "43space dành cho chủ nhà muốn cho thuê bất động sản và người đang tìm nơi để thuê.",
    );
    expect(site.locale).toBe("vi_VN");
  });
});

// Pin (design-system-foundation spec 6.4, U-7, UF-29): the © name, the contact address and its links stay (BR-4, DSF-D2).
describe("siteConfig legal name and contact", () => {
  it("siteConfig_legalNameContactAndLinks", async () => {
    const site = await loadSiteConfig();
    expect(site.legalName).toBe("SunVibe");
    expect(site.contactEmail).toBe("admin@sunvibe.vn");
    expect(site.links.contact).toBe("mailto:admin@sunvibe.vn");
    expect(site.links.waitlist.startsWith("mailto:admin@sunvibe.vn?subject=")).toBe(true);
  });
});

// One name on the frame, page titles and share cards (owner decision 2026-12-13, spelling 2026-12-19; D11-12, SV-369).
describe("siteConfig frame name and metadata name", () => {
  it("siteConfig_frameNameAndMetadataName", async () => {
    const site = await loadSiteConfig();
    expect(site.name).toBe("43space");
    expect((site as { metadataName?: string }).metadataName).toBe("43space");
    expect(site.logo).toBe("/images/brand/43space-logo-white.png");
  });
});

it("siteConfig_logoDarkPath", async () => {
  const site = await loadSiteConfig();
  expect(site.logoDark).toBe("/images/brand/43space-logo-dark.png");
});

describe("siteConfig.url", () => {
  it("defaultsToTheWwwHost (G2 D-44, SV-024: www.sunvibe.vn serves the pages, the apex redirects to it)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
    expect((await loadSiteConfig()).url).toBe("https://www.sunvibe.vn");
  });

  it("takesNextPublicSiteUrlWhenSet", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example.test");
    expect((await loadSiteConfig()).url).toBe("https://preview.example.test");
  });
});
