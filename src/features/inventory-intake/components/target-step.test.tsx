import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { IntakeBlock } from "../types";

import { IntakeProvider } from "./intake-context";
import { TargetStep } from "./target-step";

const texts = en.InventoryIntake.target;

const parts: IntakeBlock = {
  status: "DRAFT",
  version: 0,
  selection: { spaceIds: ["S1"] },
  source: { rentalScope: "PARTS", spaces: [{ spaceId: "S1", code: "P101" }] },
};

function renderStep() {
  const controller = {
    leadId: "L1",
    wardCode: null,
    block: parts,
    viewer: { assignee: true, manager: false },
    epoch: 0,
    busy: false,
    setBusy: vi.fn(),
    reload: vi.fn(async () => undefined),
    apply: vi.fn(),
    leave: vi.fn(),
    notify: vi.fn(),
    visit: () => 0,
  };
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <IntakeProvider value={controller}>
        <TargetStep mode="act" />
      </IntakeProvider>
    </NextIntlClientProvider>,
  );
}

const save = () => screen.getByRole("button", { name: texts.save });

describe("TargetStep refused twice for the same reason (SV-161)", () => {
  it.each([
    ["noWayChosen", null, texts.problems.mode],
    ["noPropertyPicked", texts.link, texts.problems.property],
  ])("%s_savedAgain_takesTheFocusToTheProblemAgain", async (_name, choice, message) => {
    renderStep();
    if (choice !== null) fireEvent.click(screen.getByRole("radio", { name: choice }));

    await act(async () => void fireEvent.click(save()));
    expect(document.activeElement?.textContent).toBe(message);
    save().focus();
    await act(async () => void fireEvent.click(save()));
    expect(document.activeElement?.textContent).toBe(message);
  });
});
