import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { IntakeBlock } from "../types";

import { renderStep } from "./intake-page.test-support";
import { RestorationStep } from "./restoration-step";

const block: IntakeBlock = { status: "COMPLETED", version: 7, gate: { ready: true, reasons: [] } };

describe("RestorationStep", () => {
  it("restorationStep_paper_wordsOfPaper", () => {
    renderStep(<RestorationStep />, { block: { ...block, ownerPath: "PAPER", paperOwner: { state: "CHECKED" } } });
    expect(screen.getByText("The landlord's new evidence has been checked.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/owner|confirmed/i);
  });

  it("restorationStep_account_wordsOfToday", () => {
    for (const path of [{}, { ownerPath: "ACCOUNT" }, { ownerPath: null }] as const) {
      const { unmount } = renderStep(<RestorationStep />, { block: { ...block, ...path } });
      expect(screen.getByText("The owner has confirmed again and the owner check is done.")).toBeTruthy();
      unmount();
    }
  });
});
