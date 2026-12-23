import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/login" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

import { AuthModeSwitch, AuthPanelCopy } from "./auth-mode";

// SV-011, D11-13: the panel of the auth pages keeps its English copy and promises no AI feature.
describe("AuthPanelCopy", () => {
  beforeEach(() => {
    route.pathname = "/login";
  });

  it.each([
    ["/login", "WELCOME!", "Log in or create a new account to enjoy a safe, simple experience."],
    ["/sign-up", "GET STARTED!", "Create your account in a few simple steps."],
    ["/sign-up/verify", "GET STARTED!", "Create your account in a few simple steps."],
    ["/forgot-password", "WELCOME!", "Property rentals, for owners and tenants."],
    ["/reset-password", "WELCOME!", "Property rentals, for owners and tenants."],
  ])("authPanelCopy_perPage_noPromise: %s", (pathname, title, text) => {
    route.pathname = pathname;
    const { container } = render(<AuthPanelCopy />);

    expect(screen.getByRole("heading", { level: 2, name: title })).toBeTruthy();
    expect(container.querySelector("p")?.textContent).toBe(text);
  });
});

// The toggle while sign-up is open (SV-140 pin): both links on every log-in and sign-up page, the current one marked.
describe("AuthModeSwitch", () => {
  it.each([
    ["/login", "LOG IN"],
    ["/login/phone", "LOG IN"],
    ["/sign-up", "SIGN UP"],
    ["/sign-up/verify", "SIGN UP"],
  ])("authModeSwitch_open_bothLinks: %s", (pathname, current) => {
    route.pathname = pathname;
    render(<AuthModeSwitch />);

    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["LOG IN", "/login"],
      ["SIGN UP", "/sign-up"],
    ]);
    expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.textContent)).toEqual([current]);
  });

  it("authModeSwitch_otherAuthPage_nothing", () => {
    route.pathname = "/forgot-password";
    expect(render(<AuthModeSwitch />).container.innerHTML).toBe("");
  });
});
