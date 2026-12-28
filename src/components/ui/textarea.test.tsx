import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Textarea } from "./textarea";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

// Pins (design-system-foundation spec 6.4): what the Textarea callers rely on, before the 43Space restyle.
describe("Textarea (pins)", () => {
  it("textarea_ariaInvalidOnlyWhenInvalid", () => {
    render(
      <>
        <Textarea aria-label="Bad" invalid />
        <Textarea aria-label="Good" />
      </>,
    );

    expect(screen.getByRole("textbox", { name: "Bad" }).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Good" }).hasAttribute("aria-invalid")).toBe(false);
  });

  it("textarea_spellCheck_isOffUnlessTheCallerSetsIt", () => {
    render(
      <>
        <Textarea aria-label="Note" />
        <Textarea aria-label="Checked" spellCheck />
      </>,
    );

    expect(screen.getByRole("textbox", { name: "Note" }).getAttribute("spellcheck")).toBe("false");
    expect(screen.getByRole("textbox", { name: "Checked" }).getAttribute("spellcheck")).toBe("true");
  });

  it("textarea_passesPropsAndClassName", () => {
    const onChange = vi.fn();
    render(
      <>
        <Textarea
          aria-label="Note"
          id="note"
          value="First line"
          onChange={onChange}
          aria-describedby="note-hint"
          className="caller-own-class"
        />
        <Textarea aria-label="Locked" disabled />
        <Textarea aria-label="Kept" readOnly defaultValue="kept" />
      </>,
    );

    const textarea = screen.getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement;
    expect(textarea.id).toBe("note");
    expect(textarea.value).toBe("First line");
    expect(textarea.getAttribute("aria-describedby")).toBe("note-hint");
    expect(classTokens(textarea)).toContain("caller-own-class");
    fireEvent.change(textarea, { target: { value: "Second line" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("textbox", { name: "Locked" }) as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByRole("textbox", { name: "Kept" }) as HTMLTextAreaElement).readOnly).toBe(true);
  });
});
