import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { siteConfig } from "@/config/site";
import messages from "@/i18n/messages/vi.json";

import { SiteFooter } from "./site-footer";

afterEach(() => vi.unstubAllEnvs());

describe("SiteFooter", () => {
  it("siteFooter_logoAndTagline", () => {
    render(<SiteFooter />);
    const home = screen.getByRole("link", { name: `${siteConfig.name} home` });
    expect(home.getAttribute("href")).toBe("/");
    const image = within(home).getByRole("img", { name: siteConfig.name });
    expect(decodeURIComponent(image.getAttribute("src") ?? "")).toContain("/images/brand/43space-logo-dark.png");
    expect(screen.getByText(messages.SiteFooter.tagline)).toBeTruthy();
  });

  it("siteFooter_onlyLinksWithDestination", () => {
    vi.stubEnv("NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED", "true");
    const footer = render(<SiteFooter />);
    expect(screen.getByRole("link", { name: messages.SiteFooter.findApartments }).getAttribute("href")).toBe("/#home-listings");
    const about = within(screen.getByRole("navigation", { name: messages.SiteFooter.information }));
    expect(about.getByRole("link", { name: messages.SiteFooter.about }).getAttribute("href")).toBe("/#home-service");
    footer.unmount();

    vi.stubEnv("NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED", "false");
    render(<SiteFooter />);
    expect(screen.queryByRole("link", { name: messages.SiteFooter.findApartments })).toBeNull();
    expect(screen.queryByRole("navigation", { name: messages.SiteFooter.support })).toBeNull();
    expect(screen.getByRole("link", { name: messages.SiteFooter.about }).getAttribute("href")).toBe("/#home-service");
  });

  it("siteFooter_showsLegalNameAndContact", () => {
    render(<SiteFooter />);

    const footer = within(screen.getByRole("contentinfo"));
    expect(footer.getByText((text) => text.endsWith(siteConfig.legalName))).toBeTruthy();
    const contact = footer.getByRole("link", { name: (name) => name.includes(siteConfig.contactEmail) });
    expect(contact.getAttribute("href")).toBe(siteConfig.links.contact);
  });

  it("siteFooter_legalContactAndBackToTop", () => {
    render(<SiteFooter />);

    expect(screen.getByText("© 2026 SunVibe")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Liên hệ: admin@sunvibe.vn" }).getAttribute("href")).toBe(
      siteConfig.links.contact,
    );
  });

  it("siteFooter_pageSurfaceWithLogo", () => {
    render(<SiteFooter />);
    const footer = screen.getByRole("contentinfo");
    expect([...footer.classList]).toEqual(expect.arrayContaining(["bg-page", "border-t", "border-line"]));
    const image = footer.querySelector("img");
    expect(decodeURIComponent(image?.getAttribute("src") ?? "")).toContain("/images/brand/43space-logo-dark.png");
    for (const link of screen.getAllByRole("link")) {
      expect(link.classList.contains("focus-visible:outline-focus")).toBe(true);
      expect(link.classList.contains("focus-visible:outline-focus-inverse")).toBe(false);
    }
  });

  it("siteFooter_noPrototypeLine", () => {
    render(<SiteFooter />);
    expect(screen.queryByText(/prototype/i)).toBeNull();
  });
});
