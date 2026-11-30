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
});
