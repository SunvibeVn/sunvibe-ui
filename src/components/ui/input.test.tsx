import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Input } from "./input";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

// Pins (design-system-foundation spec 6.4): what the Input callers rely on, before the 43Space restyle.
describe("Input (pins)", () => {
  it("input_ariaInvalidOnlyWhenInvalid", () => {
    render(
      <>
        <Input aria-label="Bad" invalid />
        <Input aria-label="Good" />
      </>,
    );

    expect(screen.getByRole("textbox", { name: "Bad" }).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Good" }).hasAttribute("aria-invalid")).toBe(false);
  });

  it("input_passesPropsAndClassName", () => {
    const onChange = vi.fn();
    render(
      <>
        <Input
          aria-label="Name"
          id="contact-name"
          value="Lan"
          onChange={onChange}
          aria-describedby="contact-name-hint"
          className="caller-own-class"
          compact
        />
        <Input aria-label="Locked" disabled />
        <Input aria-label="Kept" readOnly defaultValue="kept" />
      </>,
    );

    const input = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(input.id).toBe("contact-name");
    expect(input.value).toBe("Lan");
    expect(input.getAttribute("aria-describedby")).toBe("contact-name-hint");
    expect(classTokens(input)).toContain("caller-own-class");
    fireEvent.change(input, { target: { value: "Lan Anh" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("textbox", { name: "Locked" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("textbox", { name: "Kept" }) as HTMLInputElement).readOnly).toBe(true);
  });
});
