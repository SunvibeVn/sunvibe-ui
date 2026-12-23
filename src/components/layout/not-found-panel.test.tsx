import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { buttonClass } from "@/components/ui/button";
import { siteConfig } from "@/config/site";
import vi from "@/i18n/messages/vi.json";

import { NotFoundPanel } from "./not-found-panel";

describe("NotFoundPanel (marketing-landing SV-250)", () => {
  it("notFoundPanel_rendersImageLogo", () => {
    render(<NotFoundPanel texts={vi.NotFound} lang="vi" />);

    const logo = screen.getByRole("img", { name: siteConfig.name });
    expect(decodeURIComponent(logo.getAttribute("src") ?? "")).toContain("/images/brand/43space-logo-dark.png");
    expect(logo.classList.contains("h-9")).toBe(true);
    expect(screen.getByRole("heading", { level: 1 }).classList.contains("font-serif")).toBe(true);
  });

  it("notFoundPanel_rendersTitleMessageAndHomeLink", () => {
    const { container } = render(<NotFoundPanel texts={vi.NotFound} lang="vi" />);

    expect(screen.getByRole("heading", { level: 1, name: "Không tìm thấy trang" })).toBeTruthy();
    expect(screen.getByText(vi.NotFound.message)).toBeTruthy();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toBe("Về trang chủ");
    expect(links[0].getAttribute("href")).toBe("/");
    expect((container.firstElementChild as HTMLElement).getAttribute("lang")).toBe("vi");
  });

  // design-system-foundation spec 4.8: the home link is the primary button at its default size (UF-32).
  it("notFoundPanel_homeLinkUsesThePrimaryButtonClass", () => {
    render(<NotFoundPanel texts={vi.NotFound} lang="vi" />);

    expect(screen.getByRole("link", { name: "Về trang chủ" }).getAttribute("class")).toBe(buttonClass({ variant: "primary" }));
  });

  // listing-search E07-S8 spec 3.8 (E07S8-D16): an optional search link after "Về trang chủ", a secondary button.
  it("notFoundPanel_searchLink_afterHome", () => {
    render(
      <NotFoundPanel
        texts={vi.ListingDetail.notFound}
        lang="vi"
        search={{ href: "/rentals/long-term", label: vi.ListingSearch.notFound.searchLink }}
      />,
    );

    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Về trang chủ", "/"],
      ["Tìm căn thuê", "/rentals/long-term"],
    ]);
    expect(links[0].getAttribute("class")).toBe(buttonClass({ variant: "primary" }));
    expect(links[1].getAttribute("class")).toBe(buttonClass({ variant: "secondary" }));
  });
});
