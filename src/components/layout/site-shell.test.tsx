import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SiteShell } from "./site-shell";

// Pin (design-system-foundation spec 6.4, U-15, U-19): the frame's order, its "#top" anchor and the header slot.
describe("SiteShell (pin)", () => {
  it("siteShell_headerMainFooterAndActions", () => {
    const { container } = render(
      <SiteShell headerActions={<span data-testid="header-actions">Account</span>}>
        <p>Page body</p>
      </SiteShell>,
    );

    const top = container.querySelector("#top") as HTMLElement;
    expect(top).not.toBeNull();
    const header = screen.getByRole("banner");
    const main = screen.getByRole("main");
    const footer = screen.getByRole("contentinfo");
    expect(Array.from(top.children)).toEqual([header, main, footer]);
    expect(main.textContent).toBe("Page body");
    expect(header.contains(screen.getByTestId("header-actions"))).toBe(true);
  });
});
