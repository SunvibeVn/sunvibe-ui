import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Alert } from "./alert";

// Pins (design-system-foundation spec 6.4): the roles and the text that the 29 alert-reading tests rely on (UF-12).
describe("Alert (pins)", () => {
  it("alert_roleByTone", () => {
    render(
      <>
        <Alert tone="error">Error text</Alert>
        <Alert tone="success">Success text</Alert>
        <Alert tone="info">Info text</Alert>
        <Alert>Default text</Alert>
      </>,
    );

    expect(screen.getByRole("alert").textContent).toBe("Error text");
    expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual([
      "Success text",
      "Info text",
      "Default text",
    ]);
  });

  it("alert_textIsTitleAndChildren", () => {
    render(
      <>
        <Alert tone="error" title="Could not save">
          Try again.
        </Alert>
        <Alert tone="success">Saved.</Alert>
      </>,
    );

    expect(screen.getByRole("alert").textContent).toBe("Could not saveTry again.");
    expect(screen.getByRole("status").textContent).toBe("Saved.");
  });
});

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const TONES = ["error", "warning", "success", "info"] as const;
const toneClasses = (tone: string) => [`border-${tone}-line`, `bg-${tone}-surface`, `text-${tone}`];

// design-system-foundation spec 4.6 "Alert", DSF-D10, DSF-S5: a warning tone, and an icon that tells the tones apart
// without colour.
describe("Alert tones and icons", () => {
  it("alert_warningTone_status", () => {
    render(<Alert tone="warning">Check the ward before you send.</Alert>);

    const alert = screen.getByRole("status");
    expect(classTokens(alert)).toEqual(expect.arrayContaining(toneClasses("warning")));
    expect(alert.firstElementChild?.matches('svg[data-tone-icon="warning"]')).toBe(true);
    expect(alert.textContent).toBe("Check the ward before you send.");
  });

  it("alert_eachToneHasItsIcon", () => {
    for (const tone of TONES) {
      const { container, unmount } = render(<Alert tone={tone}>Text of {tone}</Alert>);
      const alert = container.firstElementChild as HTMLElement;
      expect(alert.firstElementChild?.matches(`svg[data-tone-icon="${tone}"]`)).toBe(true);
      expect(alert.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
      const tokens = classTokens(alert);
      expect(tokens).toEqual(expect.arrayContaining(toneClasses(tone)));
      const others = TONES.filter((other) => other !== tone).flatMap(toneClasses);
      expect(tokens.filter((token) => others.includes(token))).toEqual([]);
      unmount();
    }
  });

  it("alert_toneLabelNamesTheIcon", () => {
    const labelled = render(
      <Alert tone="warning" title="Not sent" toneLabel="Warning">
        Check the ward.
      </Alert>,
    );
    const image = screen.getByRole("img", { name: "Warning" });
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(image.querySelector('svg[data-tone-icon="warning"]')).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Not sentCheck the ward.");
    labelled.unmount();

    render(<Alert tone="warning">Check the ward.</Alert>);
    expect(screen.queryByRole("img")).toBeNull();
  });
});
