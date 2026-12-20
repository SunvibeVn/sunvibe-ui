import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { UserMenuPanel } from "@/features/auth/public";
import { siteConfig } from "@/config/site";

import { SiteHeader } from "./site-header";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

const actions = <span data-testid="header-actions">Account</span>;

// Header destinations and the action slot (V9-19 spec 2.1).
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

  it("siteHeader_noNavItems", () => {
    render(<SiteHeader actions={actions} />);
    for (const name of ["Features", "Contact", "Get early access"]) {
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
  });

  it("siteHeader_actionsAtTheRight", () => {
    render(<SiteHeader actions={actions} />);
    const action = screen.getByTestId("header-actions");
    expect(screen.getByRole("banner").contains(action)).toBe(true);
    expect(classTokens(action.parentElement!)).toContain("justify-self-end");
  });
});

// V9-19 spec 2.1, revision 4 (SV-382): the bar is full width with the prototype's padding, not the site container.
describe("SiteHeader width", () => {
  it("siteHeader_fullWidthWithPrototypePadding", () => {
    render(<SiteHeader actions={actions} />);

    const grid = screen.getByRole("banner").querySelector("nav")!;
    const tokens = classTokens(grid);
    expect(tokens).toEqual(expect.arrayContaining(["px-3", "tablet:px-6", "compact:px-10"]));
    expect(tokens).not.toContain("max-w-site");
    expect(tokens).not.toContain("mx-auto");
    expect(tokens).not.toContain("px-(--layout-gutter)");
    const actionsBox = classTokens(screen.getByTestId("header-actions").parentElement!);
    expect(actionsBox).toEqual(expect.arrayContaining(["gap-0", "tablet:gap-2.5", "compact:gap-6"]));
    expect(actionsBox.filter((token) => /^(sm:)?gap-0\.5$|^sm:gap-2$/.test(token))).toEqual([]);
  });
});

// The header's rules for every link and button inside it, those of `actions` included (spec 4.8): the ink focus
// outline, 44x44 below `sm` and 24x24 from `sm`. None sets a display, which would beat the items' own `hidden`.
const DESCENDANT_RULES = [
  "[&_a:focus-visible]:outline-2",
  "[&_a:focus-visible]:outline-offset-2",
  "[&_a:focus-visible]:outline-focus",
  "[&_button:focus-visible]:outline-2",
  "[&_button:focus-visible]:outline-offset-2",
  "[&_button:focus-visible]:outline-focus",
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

// V9-19 spec 2.1: the page-coloured frame with the owner's logo.
describe("SiteHeader on the page surface", () => {
  it("siteHeader_pageSurfaceWithLine", () => {
    render(<SiteHeader actions={actions} />);

    const header = screen.getByRole("banner");
    expect(header.hasAttribute("data-site-header")).toBe(true);
    const tokens = classTokens(header);
    expect(tokens).toEqual(expect.arrayContaining(["bg-page", "border-b", "border-line", "sticky", "top-0", "focus-within:transition-none", ...DESCENDANT_RULES]));
    expect(tokens.some((token) => token.includes("outline-focus-inverse"))).toBe(false);
    expect(tokens.filter((token) => token.includes("[&_") && DISPLAY.test(token))).toEqual([]);
    const logoLink = screen.getByRole("link", { name: `${siteConfig.name} home` });
    expect(classTokens(logoLink)).toContain("inline-flex");
    const image = logoLink.querySelector("img") as HTMLImageElement;
    expect(decodeURIComponent(image.getAttribute("src") ?? "")).toContain("/images/brand/43space-logo-dark.png");
  });

  it("siteHeader_actionsVisibleOnPage", () => {
    const { container } = render(<SiteHeader actions={<UserMenuPanel />} />);
    const link = screen.getByRole("link", { name: "Log in" });
    expect(classTokens(link)).toEqual(expect.arrayContaining(["size-11", "text-ink", "hover:bg-surface-muted"]));
    expect(container.querySelector('[class*="text-white"], [class*="bg-white"]')).toBeNull();
  });
});
