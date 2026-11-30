import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { controlClass } from "./control-class";
import { Input } from "./input";
import { Select } from "./select";
import { Textarea } from "./textarea";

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

const tokensOf = (classes: string) => classes.split(/\s+/).filter(Boolean);
const FOCUS = ["focus:outline-2", "focus:outline-offset-0", "focus:outline-focus", "focus:ring-4", "focus:ring-surface"];
const DISABLED = ["disabled:bg-disabled-surface", "disabled:text-disabled-ink", "disabled:cursor-not-allowed"];

// design-system-foundation spec 4.5, 4.6 "Controls": one class set per property, the chosen look's only.
describe("controlClass", () => {
  it("controlClass_invalidBorderStaysError", () => {
    const invalid = tokensOf(controlClass({ invalid: true }));
    expect(invalid).toEqual(expect.arrayContaining(["border-error", "focus:border-error"]));
    expect(invalid.filter((token) => ["border-line-strong", "focus:border-focus", "hover:border-ink-muted"].includes(token))).toEqual(
      [],
    );
    const valid = tokensOf(controlClass());
    expect(valid).toEqual(expect.arrayContaining(["border-line-strong", "focus:border-focus", "hover:border-ink-muted"]));
    expect(valid.filter((token) => ["border-error", "focus:border-error"].includes(token))).toEqual([]);

    render(<Input aria-label="Bad" invalid />);
    const rendered = classTokens(screen.getByRole("textbox", { name: "Bad" }));
    expect(rendered).toEqual(expect.arrayContaining(["border-error", "focus:border-error"]));
    expect(rendered).not.toContain("border-line-strong");
  });

  it("controlClass_readOnlyAndFocusOutline", () => {
    const readOnly = tokensOf(controlClass({ readOnly: true }));
    expect(readOnly).toEqual(expect.arrayContaining(["read-only:bg-surface-muted", "read-only:text-ink-muted"]));
    expect(readOnly.filter((token) => ["bg-surface-muted", "text-ink-muted"].includes(token))).toEqual([]);
    const plain = tokensOf(controlClass());
    expect(plain.filter((token) => /^read-only:/.test(token) || ["bg-surface-muted", "text-ink-muted"].includes(token))).toEqual(
      [],
    );

    render(
      <>
        <Input aria-label="First tier start" readOnly className="bg-slate-50 text-slate-500" />
        <Textarea aria-label="Kept note" readOnly />
        <Select aria-label="Status">
          <option value="a">A</option>
        </Select>
      </>,
    );
    const feeTier = classTokens(screen.getByRole("textbox", { name: "First tier start" }));
    expect(feeTier).toEqual(
      expect.arrayContaining([
        "read-only:bg-surface-muted",
        "read-only:text-ink-muted",
        "disabled:bg-disabled-surface",
        "disabled:text-disabled-ink",
        "bg-slate-50",
        "text-slate-500",
      ]),
    );
    expect(classTokens(screen.getByRole("textbox", { name: "Kept note" }))).toEqual(
      expect.arrayContaining(["read-only:bg-surface-muted", "read-only:text-ink-muted"]),
    );
    expect(classTokens(screen.getByRole("combobox", { name: "Status" })).filter((token) => /^read-only:/.test(token))).toEqual(
      [],
    );

    for (const options of [{}, { invalid: true }, { compact: true }, { readOnly: true }]) {
      const tokens = tokensOf(controlClass(options));
      expect(tokens).toEqual(expect.arrayContaining([...DISABLED, ...FOCUS]));
      expect(tokens).not.toContain("focus:outline-none");
    }
    expect(plain).toEqual(expect.arrayContaining(["px-4", "py-3"]));
    expect(plain.filter((token) => ["px-3", "py-2"].includes(token))).toEqual([]);
    const compact = tokensOf(controlClass({ compact: true }));
    expect(compact).toEqual(expect.arrayContaining(["px-3", "py-2"]));
    expect(compact.filter((token) => ["px-4", "py-3"].includes(token))).toEqual([]);
  });

  it("controlClass_focusVisibleOnDarkSurface", () => {
    for (const options of [{}, { invalid: true }]) {
      const tokens = tokensOf(controlClass(options));
      expect(tokens).toEqual(
        expect.arrayContaining(["focus:outline-focus", "focus:outline-offset-0", "focus:ring-4", "focus:ring-surface"]),
      );
      expect(tokens).not.toContain("focus:outline-none");
    }
  });

  it("controlClass_focusWithinKeepsTheIndicator", () => {
    // Chromium's date and datetime-local inputs have a focus stop inside the control (the calendar button): there the
    // input matches :focus-within but not :focus, so the same indicator is written for both (e2e
    // keyboard_focusVisibleAndNotHidden walks the date field of /list-with-us).
    const focusWithin = FOCUS.map((token) => token.replace(/^focus:/, "focus-within:"));
    for (const options of [{}, { invalid: true }, { compact: true }, { readOnly: true }]) {
      const tokens = tokensOf(controlClass(options));
      expect(tokens).toEqual(expect.arrayContaining([...FOCUS, ...focusWithin]));
      expect(tokens).not.toContain("focus-within:outline-none");
    }

    render(<Input aria-label="Available from" type="date" />);
    expect(classTokens(screen.getByLabelText("Available from"))).toEqual(expect.arrayContaining(focusWithin));
  });
});
