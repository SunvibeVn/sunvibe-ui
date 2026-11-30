import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { headerNav } from "@/config/navigation";
import { siteConfig } from "@/config/site";

import { SiteHeader } from "./site-header";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

const SM_DISPLAY = ["sm:inline", "sm:inline-block", "sm:inline-flex", "sm:flex", "sm:block"];

/** Hidden below `sm` in either form of spec 6.4: `hidden` with one `sm:` display class, or `max-sm:hidden`. */
function hiddenBelowSm(element: Element) {
  const tokens = classTokens(element);
  if (tokens.includes("max-sm:hidden")) return true;
  return tokens.includes("hidden") && tokens.filter((token) => SM_DISPLAY.includes(token)).length === 1;
}

const actions = <span data-testid="header-actions">Account</span>;

// Pins (design-system-foundation spec 6.4, U-1, U-17): the header's links, their order and their hiding on phones.
describe("SiteHeader (pins)", () => {
  it("siteHeader_logoLinkToHome", () => {
    render(<SiteHeader />);

    const homeLinks = screen.getAllByRole("link").filter((link) => link.getAttribute("href") === "/");
    expect(homeLinks).toHaveLength(1);
    expect(screen.getByRole("link", { name: `${siteConfig.name} home` })).toBe(homeLinks[0]);
  });

  it("siteHeader_navItemsTargetsAndVisibility", () => {
    render(<SiteHeader actions={actions} />);

    expect(headerNav.map((link) => [link.label, link.href])).toEqual([
      ["Features", "/#features"],
      ["Contact", siteConfig.links.contact],
    ]);
    for (const item of headerNav) {
      const link = screen.getByRole("link", { name: item.label });
      expect(link.getAttribute("href")).toBe(item.href);
      expect(hiddenBelowSm(link)).toBe(true);
    }
    const cta = screen.getByRole("link", { name: "Get early access" });
    expect(cta.getAttribute("href")).toBe(siteConfig.links.waitlist);
    expect(hiddenBelowSm(cta)).toBe(true);
  });

  it("siteHeader_actionsBetweenNavAndCta", () => {
    render(<SiteHeader actions={actions} />);

    const ordered = [
      screen.getByRole("link", { name: "Features" }),
      screen.getByRole("link", { name: "Contact" }),
      screen.getByTestId("header-actions"),
      screen.getByRole("link", { name: "Get early access" }),
    ];
    const header = screen.getByRole("banner");
    ordered.forEach((element) => expect(header.contains(element)).toBe(true));
    for (let index = 1; index < ordered.length; index += 1) {
      expect(ordered[index - 1].compareDocumentPosition(ordered[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});
