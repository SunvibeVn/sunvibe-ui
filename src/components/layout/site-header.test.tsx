import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { buttonClass } from "@/components/ui/button";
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
  it("siteHeader_rendersGivenActions", () => {
    render(<SiteHeader actions={<button type="button">Account</button>} />);

    expect(screen.getByRole("banner").contains(screen.getByRole("button", { name: "Account" }))).toBe(true);
  });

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

// The header's rules for every link and button inside it, those of `actions` included (spec 4.8): the inverse focus
// outline, 44x44 below `sm` and 24x24 from `sm`. None sets a display, which would beat the items' own `hidden`.
const DESCENDANT_RULES = [
  "[&_a:focus-visible]:outline-2",
  "[&_a:focus-visible]:outline-offset-2",
  "[&_a:focus-visible]:outline-focus-inverse",
  "[&_button:focus-visible]:outline-2",
  "[&_button:focus-visible]:outline-offset-2",
  "[&_button:focus-visible]:outline-focus-inverse",
  "max-sm:[&_a]:min-h-11",
  "max-sm:[&_a]:min-w-11",
  "max-sm:[&_button]:min-h-11",
  "max-sm:[&_button]:min-w-11",
  "sm:[&_a]:min-h-6",
  "sm:[&_a]:min-w-6",
  "sm:[&_button]:min-h-6",
  "sm:[&_button]:min-w-6",
];
const DISPLAY = /:(block|inline|inline-block|inline-flex|flex|grid|inline-grid|hidden|contents|table)$/;

// design-system-foundation spec 4.8, DSF-S9: the green frame with the owner's logo.
describe("SiteHeader on the 43Space frame", () => {
  it("siteHeader_brandSurfaceWithLogoLink", () => {
    render(<SiteHeader actions={actions} />);

    const header = screen.getByRole("banner");
    expect(header.hasAttribute("data-site-header")).toBe(true);
    const tokens = classTokens(header);
    expect(tokens).toEqual(expect.arrayContaining(["bg-brand", "sticky", "top-0", ...DESCENDANT_RULES]));
    expect(tokens.filter((token) => token.includes("[&_") && DISPLAY.test(token))).toEqual([]);
    const logoLink = screen.getByRole("link", { name: `${siteConfig.name} home` });
    expect(classTokens(logoLink)).toContain("inline-flex");
    const image = logoLink.querySelector("img") as HTMLImageElement;
    expect(decodeURIComponent(image.getAttribute("src") ?? "")).toContain(siteConfig.logo);
  });

  it("siteHeader_itemsGapNarrowBelowMd", () => {
    render(<SiteHeader actions={actions} />);

    const group = screen.getByTestId("header-actions").parentElement as HTMLElement;
    expect(group.contains(screen.getByRole("link", { name: "Features" }))).toBe(true);
    expect(group.contains(screen.getByRole("link", { name: "Get early access" }))).toBe(true);
    expect(classTokens(group)).toEqual(expect.arrayContaining(["gap-4", "md:gap-6"]));
    expect(classTokens(group)).not.toContain("sm:gap-6");
  });

  it("siteHeader_ctaKeepsItsSmallerPadding", () => {
    render(<SiteHeader />);

    const tokens = classTokens(screen.getByRole("link", { name: "Get early access" }));
    expect(tokens).toEqual(
      expect.arrayContaining([...buttonClass({ variant: "inverse" }).split(" "), "px-4!", "py-2!", "max-sm:hidden"]),
    );
  });
});
