import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/login" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

import { AuthPanelCopy } from "./auth-mode";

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
