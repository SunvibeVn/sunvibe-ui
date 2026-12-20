import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: vi.fn(async (namespace: "Home") => createTranslator({ locale: "vi", messages, namespace })),
  };
});

import { SearchSection } from "./search-section";

// The search section (marketing-landing home V9-19 spec 2.2): its title and the visitor's account line; no search form,
// select or sort control (OP-1 a, AC-B3), no "sunvibe" (AC-B10).
describe("SearchSection", () => {
  it("searchSection_titleItalicSerif", async () => {
    render(await SearchSection({}));

    const title = screen.getByRole("heading", { level: 2, name: "Nơi chúng ta bắt đầu" });
    expect([...title.classList]).toEqual(expect.arrayContaining(["font-serif", "italic", "text-center"]));
    expect(title.closest("section")?.id).toBe("home-search");
  });

  it("searchSection_noFormNoSelectNoSort", async () => {
    const { container } = render(await SearchSection({}));

    expect(container.querySelector("form, select, input, button, [role=search], [role=combobox]")).toBeNull();
    expect(container.textContent).not.toMatch(/sắp xếp|tìm kiếm|sort/i);
    for (const link of screen.getAllByRole("link")) expect(link.getAttribute("href")).toMatch(/^\/(sign-up|login)$/);
  });

  it("searchSection_accountLineTextAndLinks", async () => {
    const wrapped: string[] = [];
    render(
      await SearchSection({
        wrapAccount: (line) => {
          wrapped.push("account");
          return <div data-testid="guest-only">{line}</div>;
        },
      }),
    );

    const line = within(screen.getByTestId("guest-only")).getByText((_, node) => node?.tagName === "P");
    expect(line.textContent).toBe("Tìm không gian nhanh hơn: đăng ký hoặc đăng nhập");
    expect(within(line).getByRole("link", { name: "đăng ký" }).getAttribute("href")).toBe("/sign-up");
    expect(within(line).getByRole("link", { name: "đăng nhập" }).getAttribute("href")).toBe("/login");
    expect(wrapped).toEqual(["account"]);
  });

  it("searchSection_noSunvibeText", async () => {
    const { container } = render(await SearchSection({}));

    expect(container.textContent).not.toMatch(/sunvibe/i);
  });
});
