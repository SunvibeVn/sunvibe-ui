import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { siteConfig } from "@/config/site";

import { CtaSection } from "./cta-section";

// Pin (design-system-foundation spec 6.4, U-28): the CTA's texts and its waitlist link (DSF-D12).
describe("CtaSection (pin)", () => {
  it("ctaSection_textsAndLink", () => {
    render(<CtaSection />);

    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Be among the first to rent smarter with Sunvibe",
    );
    expect(
      screen.getByText("Join our early access program and help shape the future of AI-powered property leasing."),
    ).toBeTruthy();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Join the Waitlist" }).getAttribute("href")).toBe(siteConfig.links.waitlist);
  });
});
