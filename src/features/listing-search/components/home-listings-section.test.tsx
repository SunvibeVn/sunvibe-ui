import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The edges are replaced: the web switch, the server translator (the vi messages) and the list, which never resolves
// here, so the section shows its Suspense fallback as the prerendered shell does.
const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));

vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: vi.fn(async (namespace: "ListingSearch") => createTranslator({ locale: "vi", messages, namespace })),
  };
});
vi.mock("./home-listings-list", async () => {
  const { use } = await import("react");
  const never = new Promise<never>(() => {});
  return { HomeListingsList: vi.fn(() => use(never)) };
});

import { getTranslations } from "next-intl/server";

import { HomeListingsList } from "./home-listings-list";
import { HomeListingsSection } from "./home-listings-section";

// The home page section of shown listings (listing-search E07-S13 spec E07S13-D1, D4; AC-1, AC-7, AC-11): nothing while
// the switch is off; else the titled section, whose shell holds the title, the trust link (listing-detail E07-S3 spec
// E07S3-D16) and the loading sentence only.
const TITLE = "Tin cho thuê dài hạn";
const LINK = "43space kiểm tra những gì?";
const LOADING = "Đang tải danh sách tin…";

describe("HomeListingsSection", () => {
  beforeEach(() => {
    flag.enabled = true;
    vi.mocked(getTranslations).mockClear();
    vi.mocked(HomeListingsList).mockClear();
  });

  it("homeListingsSection_switchOff_rendersNothing", async () => {
    flag.enabled = false;
    let read = false;
    const searchParams = Promise.resolve({ page: "2" });
    const tracked = { then: (...args: Parameters<typeof searchParams.then>) => ((read = true), searchParams.then(...args)) };

    const section = await HomeListingsSection({ searchParams: tracked as unknown as typeof searchParams });

    expect(section).toBeNull();
    expect(read).toBe(false);
    expect(getTranslations).not.toHaveBeenCalled();
    expect(HomeListingsList).not.toHaveBeenCalled();
  });

  it("homeListingsSection_fallback_titleAndLoadingOnly", async () => {
    const searchParams = Promise.resolve({ page: "2" });

    const element = await HomeListingsSection({ searchParams });
    // Awaited, so React settles the suspended list into its fallback inside the act scope.
    const { container } = await act(async () => render(element));

    const section = container.querySelector("section");
    expect(section?.id).toBe("home-listings");
    expect(section?.className).toContain("mx-auto w-full max-w-site px-(--layout-gutter)");
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.textContent?.trim()).toBe(TITLE);
    expect(section?.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.id).not.toBe("");
    const loading = screen.getByText(LOADING);
    expect(loading.textContent?.trim()).toBe(LOADING);
    expect(section?.textContent).toBe(`${TITLE}${LINK}${LOADING}`);
    expect(container.querySelector("h1, ul, li, nav")).toBeNull();
    const links = Array.from(container.querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")]);
    expect(links).toEqual([[LINK, "/trust-policy"]]);
    expect(vi.mocked(HomeListingsList).mock.calls[0][0]).toEqual({ searchParams });
    expect(vi.mocked(HomeListingsList).mock.calls[0][0].searchParams).toBe(searchParams);
  });

  it("homeListingsSection_switchOn_trustLinkUnderTitle", async () => {
    const element = await HomeListingsSection({ searchParams: Promise.resolve({}) });
    const { container } = await act(async () => render(element));

    const heading = screen.getByRole("heading", { level: 2 });
    const link = screen.getByRole("link", { name: LINK });
    expect(link.getAttribute("href")).toBe("/trust-policy");
    // Right under the title, before the list's place: shown while the list is still loading, so outside the Suspense.
    expect(heading.nextElementSibling?.contains(link)).toBe(true);
    const loading = screen.getByText(LOADING);
    expect(Boolean(link.compareDocumentPosition(loading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // A plain text link in the design system's link colour, underlined, never a button or a success tone.
    expect(link.className).toContain("text-link");
    expect(link.className).toContain("underline");
    expect(container.querySelector("button")).toBeNull();
  });

  it("homeListingsSection_titleVisible", async () => {
    const element = await HomeListingsSection({ searchParams: Promise.resolve({}) });
    await act(async () => render(element));

    // US-11 AC-1, AC-9, BR-19: the block keeps its visible title, in the service band's serif style (spec 2.4).
    const heading = screen.getByRole("heading", { level: 2, name: TITLE });
    expect(heading.className).not.toContain("sr-only");
    expect([...heading.classList]).toEqual(expect.arrayContaining(["font-serif", "text-xl", "tablet:text-[1.375rem]"]));
  });
});
