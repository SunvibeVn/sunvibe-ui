import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const formStatus = vi.hoisted(() => ({ pending: false }));

// useFormStatus reads the pending state of the enclosing form's action; the rest of react-dom stays real.
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  useFormStatus: () => ({ pending: formStatus.pending, data: null, method: null, action: null }),
}));

import { SubmitButton } from "./submit-button";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

afterEach(() => {
  formStatus.pending = false;
});

// Pin (design-system-foundation spec 6.4): what every SubmitButton caller relies on.
describe("SubmitButton (pin)", () => {
  it("submitButton_submitTypeFullWidthDisabled", () => {
    const { unmount } = render(<SubmitButton>Send</SubmitButton>);
    const idle = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(idle.getAttribute("type")).toBe("submit");
    expect(idle.disabled).toBe(false);
    expect(idle.hasAttribute("aria-busy")).toBe(false);
    expect(classTokens(idle)).toContain("w-full");
    unmount();

    render(
      <SubmitButton disabled fullWidth={false}>
        Locked
      </SubmitButton>,
    );
    const locked = screen.getByRole("button", { name: "Locked" }) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);
    expect(classTokens(locked)).not.toContain("w-full");

    formStatus.pending = true;
    render(<SubmitButton>Sending</SubmitButton>);
    const busy = screen.getByRole("button", { name: "Sending" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
  });
});
