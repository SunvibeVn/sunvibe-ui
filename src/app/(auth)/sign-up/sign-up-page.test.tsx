import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/sign-up" }));

import { resolveServerTree } from "../auth-page.test-support";
import SignUpPage from "./page";

describe("the sign up page (design-system-foundation Part A2 pin: look only, OP-9)", () => {
  it("signUpPage_rendersFieldsAndSubmit", async () => {
    render(await resolveServerTree(SignUpPage({ searchParams: Promise.resolve({}), params: Promise.resolve({}) })));

    expect(screen.getByRole("heading", { level: 1, name: "Sign Up" })).toBeTruthy();
    expect(screen.getByLabelText("Email").getAttribute("name")).toBe("email");
    expect(screen.getByText("We'll email you a 6-digit code to verify it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send verification code" }).getAttribute("type")).toBe("submit");
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
  });
});
