import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Select } from "./select";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

const options = (
  <>
    <option value="a">A</option>
    <option value="b">B</option>
  </>
);

// Pins (design-system-foundation spec 6.4): what the Select callers rely on, before the 43Space restyle.
describe("Select (pins)", () => {
  it("select_ariaInvalidOnlyWhenInvalid", () => {
    render(
      <>
        <Select aria-label="Bad" invalid>
          {options}
        </Select>
        <Select aria-label="Good">{options}</Select>
      </>,
    );

    expect(screen.getByRole("combobox", { name: "Bad" }).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("combobox", { name: "Good" }).hasAttribute("aria-invalid")).toBe(false);
  });

  it("select_passesPropsAndClassName", () => {
    const onChange = vi.fn();
    render(
      <>
        <Select
          aria-label="Status"
          id="status"
          value="a"
          onChange={onChange}
          aria-describedby="status-hint"
          className="caller-own-class"
          compact
        >
          {options}
        </Select>
        <Select aria-label="Locked" disabled>
          {options}
        </Select>
      </>,
    );

    const select = screen.getByRole("combobox", { name: "Status" }) as HTMLSelectElement;
    expect(select.id).toBe("status");
    expect(select.value).toBe("a");
    expect(select.getAttribute("aria-describedby")).toBe("status-hint");
    expect(classTokens(select)).toContain("caller-own-class");
    fireEvent.change(select, { target: { value: "b" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("combobox", { name: "Locked" }) as HTMLSelectElement).disabled).toBe(true);
  });
});
