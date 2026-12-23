import { act, render, screen, within } from "@testing-library/react";
import { use } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
  afterEach(() => vi.unstubAllEnvs());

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

  // SV-136: while sign-up is closed the visitor's line offers only the log-in page.
  it("searchSection_signUpClosed_accountLineOnlyLogsIn", async () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", "false");
    render(await SearchSection({ wrapAccount: (line) => <div data-testid="guest-only">{line}</div> }));

    expect(screen.getByTestId("guest-only").textContent).toBe("Tìm không gian nhanh hơn: đăng nhập");
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/login"]);
  });

  it("searchSection_noSunvibeText", async () => {
    const { container } = render(await SearchSection({}));

    expect(container.textContent).not.toMatch(/sunvibe/i);
  });

  // listing-search E07-S8 spec 3.6 (US-10 AC-4, BR-12; S8-AC-32): the form slot sits between the title and the account
  // line, in its own Suspense hole whose fallback is an empty box of the form's height, hidden from assistive
  // technology; without a form nothing is reserved.
  it("searchSection_formSlot_betweenTitleAndAccountLine", async () => {
    const shown = render(
      await SearchSection({
        form: <form aria-label="the form" />,
        wrapAccount: (line) => <div data-testid="guest-only">{line}</div>,
      }),
    );
    const title = screen.getByRole("heading", { level: 2, name: "Nơi chúng ta bắt đầu" });
    const form = screen.getByRole("form", { name: "the form" });
    const account = screen.getByTestId("guest-only");
    expect(form.closest("section")?.id).toBe("home-search");
    const following = (first: Node, second: Node) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(following(title, form) && following(form, account)).toBe(true);
    expect(shown.container.querySelector("[aria-hidden='true']")).toBeNull();
    shown.unmount();

    // While the form waits for its catalog read: the reserved box, empty and hidden, no field, text or button.
    const never = new Promise<never>(() => {});
    function Waiting() {
      return use(never);
    }
    const { container } = await act(async () => render(await SearchSection({ form: <Waiting /> })));
    const box = container.querySelector("section > [aria-hidden='true']") as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.textContent).toBe("");
    expect(box.childElementCount).toBe(0);
    expect(box.className).toMatch(/min-h-/);
    expect(following(screen.getByRole("heading", { level: 2 }), box)).toBe(true);
    expect(container.querySelector("form, select, input, button")).toBeNull();

    // No form given: no reserved box.
    const none = render(await SearchSection({}));
    expect(none.container.querySelector("[aria-hidden='true']")).toBeNull();
  });
});
