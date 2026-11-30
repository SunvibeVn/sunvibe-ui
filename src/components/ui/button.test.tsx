import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./button";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

// Pins (design-system-foundation spec 6.4): the behaviour every Button caller relies on, before the 43Space restyle.
describe("Button: behaviour kept by the 43Space standard (pins)", () => {
  it("button_defaultsToTypeButton", () => {
    render(
      <>
        <Button>Plain</Button>
        <Button type="submit">Send</Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "Plain" }).getAttribute("type")).toBe("button");
    expect(screen.getByRole("button", { name: "Send" }).getAttribute("type")).toBe("submit");
  });

  it("button_pending_disabledBusyWithSpinner", () => {
    render(<Button pending>Save</Button>);

    const button = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    const spinners = button.querySelectorAll("svg");
    expect(spinners).toHaveLength(1);
    expect(spinners[0].getAttribute("aria-hidden")).toBe("true");
    expect(button.firstChild).toBe(spinners[0]);
    expect(button.textContent).toBe("Save");
  });

  it("button_pending_noSecondClick", () => {
    const onClick = vi.fn();
    render(
      <Button pending onClick={onClick}>
        Save
      </Button>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it("button_disabled_notBusy", () => {
    render(<Button disabled>Save</Button>);

    const button = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(button.querySelector("svg")).toBeNull();
  });

  it("button_classNameAppendedLast", () => {
    render(<Button className="caller-own-class">Save</Button>);

    const tokens = classTokens(screen.getByRole("button", { name: "Save" }));
    expect(tokens[tokens.length - 1]).toBe("caller-own-class");
  });

  it("button_passesOtherProps", () => {
    render(
      <Button aria-label="Save the draft" data-testid="save-button" form="draft-form" name="intent" value="save">
        Save
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Save the draft" });
    expect(button.getAttribute("data-testid")).toBe("save-button");
    expect(button.getAttribute("form")).toBe("draft-form");
    expect(button.getAttribute("name")).toBe("intent");
    expect(button.getAttribute("value")).toBe("save");
  });
});
