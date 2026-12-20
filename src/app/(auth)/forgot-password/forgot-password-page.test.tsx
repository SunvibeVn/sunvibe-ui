import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/forgot-password",
}));

import { resolveServerTree } from "../auth-page.test-support";
import ForgotPasswordPage from "./page";

describe("the forgot password page (design-system-foundation Part A2 pin: look only, OP-9)", () => {
  it("forgotPasswordPage_rendersFieldsAndSubmit", async () => {
    render(await resolveServerTree(ForgotPasswordPage()));

    expect(screen.getByRole("heading", { level: 1, name: "Forgot your password?" })).toBeTruthy();
    expect(screen.getByLabelText("Email").getAttribute("name")).toBe("email");
    expect(screen.getByRole("button", { name: "Email me a reset link" }).getAttribute("type")).toBe("submit");
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
  });
});
