import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { buttonClass } from "@/components/ui/button";
import { footerNav } from "@/config/navigation";
import { siteConfig } from "@/config/site";

import { SiteFooter } from "./site-footer";

const PARAGRAPH =
  "Sunvibe is an AI-native platform for leasing apartments, houses, and offices, combining real estate expertise " +
  "with intelligent automation to make renting seamless for landlords and tenants.";

// Pins (design-system-foundation spec 6.4, U-18): every text, link and target of the footer, which DSF-D12 keeps.
describe("SiteFooter (pins)", () => {
  it("siteFooter_textsTagsAndCta", () => {
    render(<SiteFooter />);

    expect(screen.getByText(PARAGRAPH)).toBeTruthy();
    for (const tag of ["AI Matchmaking", "Agentic Workflows", "24/7 Assistant"]) {
      expect(screen.getAllByText(tag).filter((element) => !element.closest("a"))).toHaveLength(1);
    }
    expect(screen.getByRole("link", { name: "Request Early Access" }).getAttribute("href")).toBe(
      siteConfig.links.waitlist,
    );
  });

  it("siteFooter_linkGroups", () => {
    render(<SiteFooter />);

    expect(footerNav.map((group) => group.title)).toEqual(["Platform", "Solutions", "Company"]);
    for (const group of footerNav) {
      const heading = screen.getByRole("heading", { name: group.title });
      const links = within(heading.parentElement as HTMLElement).getAllByRole("link");
      expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
        group.links.map((link) => [link.label, link.href]),
      );
    }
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
    expect(screen.getByRole("link", { name: "Contact us: admin@sunvibe.vn" }).getAttribute("href")).toBe(
      siteConfig.links.contact,
    );
    expect(screen.getByRole("link", { name: "Back to top" }).getAttribute("href")).toBe("#top");
  });
});

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

// design-system-foundation spec 4.8, DSF-S9: the footer on the brand surface with the owner's logo; its two actions the
// inverse button at the default size.
describe("SiteFooter on the 43Space frame", () => {
  it("siteFooter_brandSurfaceWithLogo", () => {
    render(<SiteFooter />);

    const footer = screen.getByRole("contentinfo");
    expect(classTokens(footer)).toContain("bg-brand");
    const image = footer.querySelector("img") as HTMLImageElement;
    expect(decodeURIComponent(image.getAttribute("src") ?? "")).toContain(siteConfig.logo);
    for (const link of screen.getAllByRole("link")) {
      expect(classTokens(link)).toContain("focus-visible:outline-focus-inverse");
    }
    const inverse = buttonClass({ variant: "inverse" }).split(" ");
    for (const name of ["Request Early Access", "Back to top"]) {
      const tokens = classTokens(screen.getByRole("link", { name }));
      expect(tokens).toEqual(expect.arrayContaining(inverse));
      expect(tokens.filter((token) => /^(px|py|p)-/.test(token) || token.endsWith("!"))).toEqual(["px-6", "py-3"]);
    }
  });
});
