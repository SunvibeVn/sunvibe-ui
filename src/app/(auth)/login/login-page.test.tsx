import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/login" }));

import { resolveServerTree } from "../auth-page.test-support";
import LoginPage from "./page";

describe("the log in page (design-system-foundation Part A2 pin: look only, OP-9)", () => {
  it("loginPage_rendersFieldsAndSubmit", async () => {
    render(await resolveServerTree(LoginPage({ searchParams: Promise.resolve({}), params: Promise.resolve({}) })));

    expect(screen.getByRole("heading", { level: 1, name: "Log in" })).toBeTruthy();
    expect(screen.getByLabelText("Email").getAttribute("name")).toBe("email");
    expect(screen.getByLabelText("Password").getAttribute("name")).toBe("password");
    expect(screen.getByRole("button", { name: "Log in" }).getAttribute("type")).toBe("submit");
    expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("/forgot-password");
    expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/sign-up");
  });
});
