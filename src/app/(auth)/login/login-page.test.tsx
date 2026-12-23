import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/login" }));

import { resolveServerTree } from "../auth-page.test-support";
import LoginPage from "./page";

describe("the log in page (design-system-foundation Part A2 pin: look only, OP-9)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("loginPage_rendersFieldsAndSubmit", async () => {
    render(await resolveServerTree(LoginPage({ searchParams: Promise.resolve({}), params: Promise.resolve({}) })));

    expect(screen.getByRole("heading", { level: 1, name: "Log in" })).toBeTruthy();
    expect(screen.getByLabelText("Email").getAttribute("name")).toBe("email");
    expect(screen.getByLabelText("Password").getAttribute("name")).toBe("password");
    expect(screen.getByRole("button", { name: "Log in" }).getAttribute("type")).toBe("submit");
    expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("/forgot-password");
    expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/sign-up");
  });

  // SV-136: the log in stays as it is while sign-up is closed, without the way to a new account.
  it("loginPage_signUpClosed_sameFormNoSignUp", async () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", "false");
    const { container } = render(
      await resolveServerTree(LoginPage({ searchParams: Promise.resolve({}), params: Promise.resolve({}) })),
    );

    expect(screen.getByLabelText("Email").getAttribute("name")).toBe("email");
    expect(screen.getByRole("button", { name: "Log in" }).getAttribute("type")).toBe("submit");
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/forgot-password"]);
    expect(container.textContent).not.toMatch(/new to 43space|create an account/i);
  });
});
