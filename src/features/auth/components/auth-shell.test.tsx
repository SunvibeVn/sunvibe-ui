import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { siteConfig } from "@/config/site";

import { AuthShell } from "./auth-shell";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

// design-system-foundation spec 5.6 (Part A2): the onboarding shell on the V9-19 page, its panel a surface-muted panel
// with the image logo; the narrow bar shows the same image logo (UI/UX review M1, M2).
describe("AuthShell", () => {
  it("authShell_imageLogoInPanelAndNarrowBar", () => {
    render(<AuthShell><p>Form</p></AuthShell>);

    const homeLinks = screen.getAllByRole("link", { name: `${siteConfig.name} home` });
    expect(homeLinks).toHaveLength(2);
    for (const link of homeLinks) {
      const image = link.querySelector("img");
      expect(decodeURIComponent(image?.getAttribute("src") ?? "")).toContain("/images/brand/43space-logo-dark.png");
    }
  });

  // SV-011, D11-13: the panel promises no feature, and its picture shows none.
  it("authShell_panelNamesTheFieldOnly_noHighlights", () => {
    const { container } = render(<AuthShell><p>Form</p></AuthShell>);

    const panel = container.querySelector("aside")!;
    expect(panel.querySelector("h2")?.textContent).toBe("Property rentals, for owners and tenants.");
    expect(panel.querySelector("ul")).toBeNull();
    expect(screen.getByRole("img", { name: "Apartment buildings" })).toBeTruthy();
  });

  it("authShell_panelEdgeVisibleOnPage", () => {
    const { container } = render(<AuthShell><p>Form</p></AuthShell>);

    const panel = container.querySelector("aside")!;
    expect(classTokens(panel)).toEqual(expect.arrayContaining(["bg-surface-muted", "lg:border-r", "lg:border-line"]));
  });
});
