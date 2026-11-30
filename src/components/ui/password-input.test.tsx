import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PasswordInput } from "./password-input";

// Pin (design-system-foundation spec 6.4): the show/hide toggle every password field relies on.
describe("PasswordInput (pin)", () => {
  it("passwordInput_toggleLabelPressedAndType", () => {
    render(<PasswordInput aria-label="Password" />);

    const input = screen.getByLabelText("Password") as HTMLInputElement;
    const show = screen.getByRole("button", { name: "Show password" });
    expect(show.getAttribute("aria-pressed")).toBe("false");
    expect(input.type).toBe("password");

    fireEvent.click(show);

    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    expect(input.type).toBe("text");
  });

  // design-system-foundation spec 4.6 "PasswordInput": the toggle's focus outline, and an icon at 3:1 or more.
  it("passwordInput_toggleFocusOutlineAndIcon", () => {
    render(<PasswordInput aria-label="Password" />);

    const tokens = (screen.getByRole("button", { name: "Show password" }).getAttribute("class") ?? "").split(/\s+/);
    expect(tokens).toEqual(expect.arrayContaining(["focus-visible:outline-2", "focus-visible:outline-focus", "text-ink-muted"]));
    expect(tokens).not.toContain("text-slate-400");
  });
});
