import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The request (connection) and the stored walk over the feed are replaced; the address of a listing is the real one.
const { connection, lookupSitemapEntries } = vi.hoisted(() => ({ connection: vi.fn(), lookupSitemapEntries: vi.fn() }));
vi.mock("next/server", () => ({ connection }));
vi.mock("@/features/listing-detail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/listing-detail")>()),
  lookupSitemapEntries,
}));

import { siteConfig } from "@/config/site";

import sitemap from "./sitemap";

const SWITCH = "NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED";

beforeEach(() => {
  connection.mockReset().mockResolvedValue(undefined);
  lookupSitemapEntries.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sitemap (W33 Task G3, [DEL-5] D-AI-2)", () => {
  // Under Vitest the public listing switch is on unless it is "false".
  beforeEach(() => {
    vi.stubEnv(SWITCH, "false");
  });

  it("sitemap_listsOnlyPublicRoutes", async () => {
    // The indexable public routes, which today is / only: the auth pages are English and sign-up is not open (SV-136),
    // /list-with-us is noindex, and the workspace and account are private.
    expect((await sitemap()).map((entry) => entry.url)).toEqual([new URL("/", siteConfig.url).href]);
  });

  it("sitemap_neverListsAPrivateRoute (Review Focus 5)", async () => {
    for (const { url } of await sitemap()) {
      expect(new URL(url).pathname).not.toMatch(/^\/(workspace|account)(\/|$)/);
    }
  });
});

describe("sitemap on another host than www (W35a Task U1, D-10)", () => {
  it("sitemap_nonProductionSite_isEmpty", async () => {
    // siteConfig reads NEXT_PUBLIC_SITE_URL when it loads, so the sitemap is loaded again.
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://test.sunvibe.vn");
    vi.resetModules();
    const { default: testSiteSitemap } = await import("./sitemap");

    expect(await testSiteSitemap()).toEqual([]);
  });
});

// listing-detail E07-S4 (E07S4-D12; US-6 AC-4, US-11 AC-3): with the switch on, the trust policy page and every shown
// listing beside /.
describe("sitemap with the public listings on (listing-detail E07-S4)", () => {
  const at = (path: string) => new URL(path, siteConfig.url).href;

  beforeEach(() => {
    vi.stubEnv(SWITCH, "true");
  });

  it("sitemap_switchOn_fixedPagesAndListings", async () => {
    const steps: string[] = [];
    connection.mockImplementation(async () => {
      await Promise.resolve();
      steps.push("request");
    });
    lookupSitemapEntries.mockImplementation(async () => {
      steps.push("lookup");
      return [
        {
          code: "TD-7K3M-Q9TX",
          urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau",
          lastChangedAt: "2026-12-25T07:15:00.123456Z",
        },
        { code: "TD-9B4C-2HJK", urlWords: "", lastChangedAt: "2026-12-24T01:02:03Z" },
      ];
    });

    expect(await sitemap()).toEqual([
      { url: at("/") },
      { url: at("/trust-policy") },
      {
        url: at("/properties/can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-7k3m-q9tx"),
        lastModified: "2026-12-25T07:15:00.123456Z",
      },
      { url: at("/properties/td-9b4c-2hjk"), lastModified: "2026-12-24T01:02:03Z" },
    ]);
    // Built per request: a build never reads the API.
    expect(steps).toEqual(["request", "lookup"]);
  });

  it("sitemap_switchOnFeedNotFound_fixedPagesOnly", async () => {
    // The lookup answers no entry for the API's 404 (its switch is off).
    lookupSitemapEntries.mockResolvedValue([]);

    expect(await sitemap()).toEqual([{ url: at("/") }, { url: at("/trust-policy") }]);
  });

  it("sitemap_lookupFails_rejects", async () => {
    // Never a shorter list: a search engine would read it as listings that are gone.
    const failure = new Error("sitemap read failed");
    lookupSitemapEntries.mockRejectedValue(failure);

    await expect(sitemap()).rejects.toBe(failure);
  });

  it("sitemap_switchOffOrOtherHost_noLookup", async () => {
    vi.stubEnv(SWITCH, "false");
    expect(await sitemap()).toEqual([{ url: at("/") }]);

    vi.stubEnv(SWITCH, "true");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://test.sunvibe.vn");
    vi.resetModules();
    const { default: testSiteSitemap } = await import("./sitemap");
    expect(await testSiteSitemap()).toEqual([]);

    // Neither waits for a request either: both stay static files.
    expect(connection).not.toHaveBeenCalled();
    expect(lookupSitemapEntries).not.toHaveBeenCalled();
  });
});
