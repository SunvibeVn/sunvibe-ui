import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/reset-password",
}));

import { resolveServerTree } from "../auth-page.test-support";
import ResetPasswordPage from "./page";

describe("the reset password page (design-system-foundation Part A2 pin: look only, OP-9)", () => {
  // The SMS step of this tab: the form shows only while the tab holds a reset token (`sv_reset`, reset-progress.ts).
  beforeEach(() => sessionStorage.setItem("sv_reset", JSON.stringify({ token: "t", issuedAt: Date.now() })));
  afterEach(() => sessionStorage.clear());

  it("resetPasswordPage_rendersFieldsAndSubmit", async () => {
    render(await resolveServerTree(ResetPasswordPage({ searchParams: Promise.resolve({ via: "sms" }), params: Promise.resolve({}) })));

    expect(screen.getByRole("heading", { level: 1, name: "Set a new password" })).toBeTruthy();
    expect(screen.getByText("Code from the SMS")).toBeTruthy();
    expect(screen.getByLabelText("New password").getAttribute("name")).toBe("newPassword");
    expect(screen.getByLabelText("Confirm new password").getAttribute("name")).toBe("confirmPassword");
    expect(screen.getByRole("button", { name: "Set new password" }).getAttribute("type")).toBe("submit");
  });
});
