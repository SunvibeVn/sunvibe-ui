import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ACTION_BUTTON_CLASS } from "../../../e2e/fixtures/action-button-class";

import { Button, buttonClass, type ButtonVariant } from "./button";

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

const tokensOf = (classes: string) => classes.split(/\s+/).filter(Boolean);
const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost", "inverse", "action"];

// Spec 4.6 "Button and buttonClass": each variant's normal colour pair, and the pairs' classes it must not hold.
const NORMAL_PAIR: Record<ButtonVariant, string[]> = {
  primary: ["bg-primary", "text-ink-inverse"],
  secondary: ["bg-surface", "text-ink"],
  ghost: ["bg-transparent", "text-ink"],
  inverse: ["bg-surface", "text-ink"],
  action: ["action-gradient", "text-ink-inverse"],
};
const NEVER: Record<ButtonVariant, string[]> = {
  primary: ["bg-surface", "bg-transparent", "text-ink", "text-link", "action-gradient"],
  secondary: ["bg-primary", "bg-transparent", "text-ink-inverse", "text-link", "action-gradient"],
  ghost: ["bg-primary", "bg-surface", "text-ink-inverse", "text-link", "action-gradient"],
  inverse: ["bg-primary", "bg-transparent", "text-ink-inverse", "text-link", "action-gradient"],
  action: ["bg-primary", "bg-surface", "bg-transparent", "text-ink", "text-link"],
};
const VARIANT_COLOURS = ["bg-primary", "bg-surface", "text-ink-inverse", "text-ink", "text-link", "action-gradient"];
const DISABLED_LOOK = ["bg-disabled-surface", "text-disabled-ink", "cursor-not-allowed"];
const withVariantOf = (tokens: string[], prefix: string) => tokens.filter((token) => token.startsWith(prefix));

// design-system-foundation spec 4.6, 6.4: the 43Space looks of the button, one class per property in each output.
describe("buttonClass", () => {
  it("button_primaryIsInkWithHoverAndActive", () => {
    expect(tokensOf(buttonClass())).toEqual(expect.arrayContaining([
      "bg-primary", "text-ink-inverse", "hover:bg-primary-hover", "active:bg-primary-active",
    ]));
  });

  it("button_actionUsesGradient", () => {
    render(<Button variant="action">Tìm kiếm</Button>);
    const tokens = classTokens(screen.getByRole("button", { name: "Tìm kiếm" }));
    expect(tokens).toEqual(expect.arrayContaining([
      "action-gradient", "text-ink-inverse", "hover:brightness-110", "active:brightness-95",
    ]));
  });

  it("button_actionSizeHeights", () => {
    render(<Button size="action">Tìm kiếm</Button>);
    const tokens = classTokens(screen.getByRole("button", { name: "Tìm kiếm" }));
    expect(tokens).toEqual(expect.arrayContaining([
      "h-13", "tablet:h-14", "[@media(max-width:350px)_and_(max-height:650px)]:h-12", "text-button",
    ]));
  });

  it("actionButtonClassFixture_matchesButtonClass", () => {
    expect(ACTION_BUTTON_CLASS).toBe(buttonClass({ variant: "action", size: "action" }));
  });

  it("buttonClass_variantsUseTheTokens", () => {
    for (const variant of VARIANTS) {
      const tokens = tokensOf(buttonClass({ variant }));
      expect(tokens).toEqual(expect.arrayContaining([...NORMAL_PAIR[variant], "px-6", "py-3", "text-small"]));
      expect(tokens).toEqual(expect.arrayContaining(["focus-visible:outline-2", "focus-visible:outline-offset-2"]));
      expect(tokens.filter((token) => NEVER[variant].includes(token))).toEqual([]);
      expect(tokens.filter((token) => /^(focus|focus-visible):ring/.test(token))).toEqual([]);
    }
    expect(tokensOf(buttonClass())).toEqual(tokensOf(buttonClass({ variant: "primary" })));
  });

  it("buttonClass_inverseUsesTheInverseFocus", () => {
    const inverse = tokensOf(buttonClass({ variant: "inverse" }));
    expect(inverse).toContain("focus-visible:outline-focus-inverse");
    expect(inverse).not.toContain("focus-visible:outline-focus");
    for (const variant of ["primary", "secondary", "ghost", "action"] as const) {
      const tokens = tokensOf(buttonClass({ variant }));
      expect(tokens).toContain("focus-visible:outline-focus");
      expect(tokens).not.toContain("focus-visible:outline-focus-inverse");
    }
  });

  it("buttonClass_disabledArgumentDropsTheVariantColours", () => {
    for (const variant of VARIANTS) {
      const tokens = tokensOf(buttonClass({ variant, disabled: true }));
      const background = variant === "ghost" ? "bg-transparent" : "bg-disabled-surface";
      expect(tokens).toEqual(expect.arrayContaining([background, "text-disabled-ink", "cursor-not-allowed"]));
      expect(tokens.filter((token) => [...VARIANT_COLOURS, "cursor-progress"].includes(token))).toEqual([]);
      expect(tokens.filter((token) => /^(hover|active|disabled):/.test(token))).toEqual([]);
    }
    render(
      <Button variant="secondary" disabled>
        Locked
      </Button>,
    );
    const rendered = tokensOf(screen.getByRole("button", { name: "Locked" }).getAttribute("class") ?? "");
    expect(rendered).toEqual(tokensOf(buttonClass({ variant: "secondary", disabled: true })));
  });

  it("buttonClass_pendingLooksUnlikeDisabled", () => {
    for (const variant of VARIANTS) {
      for (const tokens of [
        tokensOf(buttonClass({ variant, pending: true })),
        tokensOf(buttonClass({ variant, pending: true, disabled: true })),
      ]) {
        expect(tokens).toEqual(expect.arrayContaining([...NORMAL_PAIR[variant], "cursor-progress"]));
        const disabledLook = tokens.filter((token) => DISABLED_LOOK.some((look) => token.split(":").pop() === look));
        expect(disabledLook).toEqual([]);
      }
      expect(buttonClass({ variant, pending: true })).not.toBe(buttonClass({ variant, disabled: true }));
    }
  });

  it("buttonClass_borderOnlyWhereItIsToday", () => {
    for (const variant of VARIANTS) {
      const tokens = tokensOf(buttonClass({ variant }));
      const borders = tokens.filter((token) => /^border(-|$)/.test(token));
      if (variant === "secondary") {
        expect(borders).toEqual(["border", "border-line-strong"]);
      } else {
        expect(borders).toEqual([]);
        expect(tokens).toContain("forced-colors:border");
      }
    }
  });

  it("buttonClass_linkKeepsHover", () => {
    for (const variant of VARIANTS) {
      const tokens = tokensOf(buttonClass({ variant }));
      expect(withVariantOf(tokens, "hover:").length).toBeGreaterThan(0);
      expect(withVariantOf(tokens, "active:").length).toBeGreaterThan(0);
      expect(withVariantOf(tokens, "enabled:")).toEqual([]);
      for (const state of [{ pending: true }, { disabled: true }]) {
        const stateTokens = tokensOf(buttonClass({ variant, ...state }));
        expect([...withVariantOf(stateTokens, "hover:"), ...withVariantOf(stateTokens, "active:")]).toEqual([]);
      }
    }
  });

  it("buttonClass_fieldsetDisabledButtonLooksDisabled", () => {
    for (const variant of VARIANTS) {
      const tokens = tokensOf(buttonClass({ variant }));
      const background = variant === "ghost" ? "disabled:bg-transparent" : "disabled:bg-disabled-surface";
      expect(tokens).toEqual(expect.arrayContaining([background, "disabled:text-disabled-ink"]));
      expect(withVariantOf(tokensOf(buttonClass({ variant, pending: true })), "disabled:")).toEqual([]);
    }
  });

  it("buttonClass_reducedMotion", () => {
    for (const variant of VARIANTS) {
      for (const state of [{}, { pending: true }, { disabled: true }, { fullWidth: true }]) {
        expect(tokensOf(buttonClass({ variant, ...state }))).toContain("motion-reduce:transition-none");
      }
    }
  });
});
