import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

// SV-383: the copy leaves room for the floating switch, and only where one stands. The distance itself: authSwitch_clearOfThePanelCopy.
describe("AuthPanelCopy beside the switch", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["/login", "true", true],
    ["/sign-up/verify", "true", true],
    ["/forgot-password", "true", false],
    ["/login", "false", false],
  ])("authPanelCopy_roomForTheSwitch: %s, sign-up open %s", (pathname, open, room) => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", open);
    route.pathname = pathname;
    const { container } = render(<AuthPanelCopy />);
    expect((container.firstElementChild as HTMLElement).classList.contains("lg:pr-5")).toBe(room);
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

// SV-136: while sign-up is closed the auth pages offer only the log in.
describe("the auth panel while sign-up is closed", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", "false"));
  afterEach(() => vi.unstubAllEnvs());

  it.each(["/login", "/login/phone", "/sign-up", "/sign-up/verify", "/forgot-password"])("authModeSwitch_closed_nothing: %s", (pathname) => {
    route.pathname = pathname;
    expect(render(<AuthModeSwitch />).container.innerHTML).toBe("");
  });

  it.each([
    ["/login", "Log in to enjoy a safe, simple experience."],
    ["/sign-up", "Property rentals, for owners and tenants."],
    ["/sign-up/details", "Property rentals, for owners and tenants."],
    ["/forgot-password", "Property rentals, for owners and tenants."],
  ])("authPanelCopy_closed_invitesNobodyToSignUp: %s", (pathname, text) => {
    route.pathname = pathname;
    const { container } = render(<AuthPanelCopy />);

    expect(screen.getByRole("heading", { level: 2, name: "WELCOME!" })).toBeTruthy();
    expect(container.querySelector("p")?.textContent).toBe(text);
  });
});
