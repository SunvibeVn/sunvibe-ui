import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { describedBy, FormField } from "./form-field";

// Pins (design-system-foundation spec 6.4): label, marks, error and hint of every form field (UF-8).
describe("FormField (pins)", () => {
  it("formField_labelRequiredOptionalErrorHint", () => {
    const { container, unmount } = render(
      <FormField id="email" label="Email" required hint="We never share it.">
        <input id="email" />
      </FormField>,
    );
    const label = container.querySelector("label") as HTMLLabelElement;
    expect(label.htmlFor).toBe("email");
    const star = Array.from(label.querySelectorAll("span")).find((span) => span.textContent === "*");
    expect(star?.getAttribute("aria-hidden")).toBe("true");
    expect(label.textContent).not.toContain("(optional)");
    const hint = container.querySelector("#email-hint") as HTMLElement;
    expect(hint.tagName).toBe("DIV");
    expect(hint.textContent).toBe("We never share it.");
    expect(container.querySelector("#email-error")).toBeNull();
    unmount();

    const optional = render(
      <FormField id="phone" label="Phone" optional hint="Optional hint" error="Enter a valid phone number.">
        <input id="phone" />
      </FormField>,
    );
    const optionalLabel = optional.container.querySelector("label") as HTMLLabelElement;
    expect(optionalLabel.textContent).toBe("Phone(optional)");
    expect(optionalLabel.textContent).not.toContain("*");
    const error = optional.container.querySelector("#phone-error") as HTMLElement;
    expect(error.tagName).toBe("P");
    expect(error.textContent).toBe("Enter a valid phone number.");
    expect(optional.container.querySelector("#phone-hint")).toBeNull();
    expect(screen.getByText("Enter a valid phone number.")).toBe(error);
  });

  it("describedBy_errorHintOrNone", () => {
    expect(describedBy("email", "Required")).toBe("email-error");
    expect(describedBy("email", "Required", true)).toBe("email-error");
    expect(describedBy("email", undefined, true)).toBe("email-hint");
    expect(describedBy("email")).toBeUndefined();
  });
});
