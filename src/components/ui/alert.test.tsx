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
