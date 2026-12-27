import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

import { IntakeMessage } from "./intake-message";
import { inWorkspace } from "./intake-page.test-support";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

describe("IntakeMessage", () => {
  const refused = { key: "errors.proof-required", correlationId: "c-1" } as const;
  const draw = (textKey?: "errors.proof-required-paper" | "errors.proof-required-manager", value: { key: "errors.proof-required"; correlationId: string } = refused) =>
    inWorkspace(
      <>
        <IntakeMessage value={value} textKey={textKey} />
        <input aria-label="elsewhere" />
      </>,
    );

  it("intakeMessage_withoutOtherWords_saysItsOwn", () => {
    render(draw());
    expect(screen.getByRole("alert").textContent).toBe("This needs a checked owner confirmation first.Support code: c-1");
  });

  it("intakeMessage_otherCase_linksToIt", () => {
    const { rerender } = render(inWorkspace(<IntakeMessage value={{ key: "errors.other-case", caseId: "C2" }} />));
    expect(screen.getByRole("alert").textContent).toContain("Another decided case ties this intake to a different property");
    expect(screen.getByRole("link", { name: "Open that case" }).getAttribute("href")).toBe("/workspace/inventory-cases/C2");
    rerender(inWorkspace(<IntakeMessage value={{ key: "errors.state" }} />));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("intakeMessage_newWordsOfTheSameMessage_leaveTheFocusAlone", () => {
    const { rerender } = render(draw("errors.proof-required-paper"));
    expect(document.activeElement?.contains(screen.getByRole("alert"))).toBe(true);
    screen.getByLabelText("elsewhere").focus();
    // The next read moved the evidence: other words for the same refusal.
    rerender(draw("errors.proof-required-manager"));
    expect(screen.getByRole("alert").textContent).toContain("A manager has to look at the landlord's record.");
    expect(document.activeElement).toBe(screen.getByLabelText("elsewhere"));
    rerender(draw("errors.proof-required-manager", { ...refused }));
    expect(document.activeElement?.contains(screen.getByRole("alert"))).toBe(true);
  });
});
