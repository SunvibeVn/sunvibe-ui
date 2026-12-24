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

  // Replaces the placement test of the old page (the block between the removed features and CTA sections): the V9-19
  // home places it after the service band (E07S13-D1 as redesigned by the owner on 2026-12-19).
  it("homePage_sectionAfterServiceBand_searchParamsNotAwaited", async () => {
    const page = await loadPage("true");
    const { ServiceSection } = await import("@/features/marketing");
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
    expect(at).toBe(children.length - 1);
    expect(types[at - 1]).toBe(ServiceSection);
    expect(children[at].props.searchParams).toBe(tracked);
    expect(read).toBe(false);
  });

  // marketing-landing home V9-19 spec 2: hero, search section (its account line for visitors only), service band, list.
  it("homePage_sectionsInPrototypeOrder", async () => {
    const page = await loadPage("true");
    const { HeroSection, SearchSection, ServiceSection } = await import("@/features/marketing");
    const { HomeListingsSection } = await import("@/features/listing-search");
    const { GuestOnly } = await import("@/features/auth/public");

    const element = page.default({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });

    const children: Array<{ type: unknown; props: Record<string, unknown> }> = element.props.children;
    expect(children.map((child) => child.type)).toEqual([HeroSection, SearchSection, ServiceSection, HomeListingsSection]);
    const wrapAccount = children[1].props.wrapAccount as (line: string) => { type: unknown; props: { children: unknown } };
    const wrapped = wrapAccount("the account line");
    expect(wrapped.type).toBe(GuestOnly);
    expect(wrapped.props.children).toBe("the account line");
  });

  // listing-search E07-S8 spec 3.6 (US-10 AC-4, BR-12; S8-AC-32): the search section gets the home place form, which
  // decides at render time (the switch, the catalog read) whether it shows; the page passes it unrendered.
  it("homePage_searchSectionGetsTheHomeSearchPanel", async () => {
    const page = await loadPage("true");
    const { SearchSection } = await import("@/features/marketing");
    const { HomeSearchPanel } = await import("@/features/listing-search");

    const searchParams = Promise.resolve({});
    const element = page.default({ params: Promise.resolve({}), searchParams });

    const children: Array<{ type: unknown; props: Record<string, unknown> }> = element.props.children;
    const search = children.find((child) => child.type === SearchSection);
    const form = search?.props.form as { type: unknown; props: Record<string, unknown> } | undefined;
    expect(form?.type).toBe(HomeSearchPanel);
    expect(form?.props).toEqual({ searchParams });
    expect(form?.props.searchParams).toBe(searchParams);
  });

  // listing-search E07-S9 spec 3.3, 6.1 (E07S9-D10): the provider of the five steps is the page's root element, around the
  // same four sections.
  it("homePage_stepsProviderAroundTheSections", async () => {
    const page = await loadPage("true");
    const { HomeSearchProvider } = await import("@/features/listing-search");

    const element = page.default({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });

    expect(element.type).toBe(HomeSearchProvider);
    expect(element.props.children).toHaveLength(4);
  });
});
