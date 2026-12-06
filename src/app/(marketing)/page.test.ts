import { afterEach, describe, expect, it, vi } from "vitest";

// The home page's head and the place of the shown listings (listing-search E07-S13 spec E07S13-D1, D3; AC-1, AC-10):
// canonical "/" only while the public switch is on, a build-time constant, and nothing new while it is off.
async function loadPage(switchValue: string) {
  vi.stubEnv("NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED", switchValue);
  vi.resetModules();
  return import("./page");
}

describe("the home page (listing-search E07-S13 spec E07S13-D1, D3)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("homePage_switchOn_canonicalOnly", async () => {
    const page = await loadPage("true");

    expect(page.metadata).toEqual({ alternates: { canonical: "/" } });
  });

  it("homePage_switchOff_noMetadata", async () => {
    const page = await loadPage("false");

    expect(page.metadata).toEqual({});
  });

  it("homePage_sectionBetweenFeaturesAndCta_searchParamsNotAwaited", async () => {
    const page = await loadPage("true");
    const { FeaturesSection, CtaSection } = await import("@/features/marketing");
    const { HomeListingsSection } = await import("@/features/listing-search");
    let read = false;
    const searchParams = Promise.resolve({});
    const tracked = { then: (...args: Parameters<typeof searchParams.then>) => ((read = true), searchParams.then(...args)) };

    const element = page.default({
      params: Promise.resolve({}),
      searchParams: tracked as unknown as typeof searchParams,
    });

    const children: Array<{ type: unknown; props: Record<string, unknown> }> = element.props.children;
    const types = children.map((child) => child.type);
    const at = types.indexOf(HomeListingsSection);
    expect(at).toBeGreaterThan(0);
    expect(types[at - 1]).toBe(FeaturesSection);
    expect(types[at + 1]).toBe(CtaSection);
    expect(children[at].props.searchParams).toBe(tracked);
    expect(read).toBe(false);
  });
});
