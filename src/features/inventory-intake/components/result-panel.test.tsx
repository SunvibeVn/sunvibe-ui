import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { IntakeBlock } from "../types";

import { type IntakeController, IntakeProvider } from "./intake-context";
import { ResultPanel } from "./result-panel";

/** A usable result whose two units are stopped from elsewhere (property-create SV-215, the labels of SV-301). */
const stopped: IntakeBlock = {
  status: "COMPLETED",
  version: 7,
  readiness: {
    state: "USABLE",
    units: [
      { unitId: "U1", unitCode: "P101", usable: false, reasons: ["PROPERTY_STOP"] },
      { unitId: "U2", unitCode: "P102", usable: false, reasons: ["UNIT_STOP"] },
    ],
  },
};

/** What the intake page gives its panels: the signed-in assignee of lead L1, with no command on its way. */
function controllerFor(block: IntakeBlock): IntakeController {
  return {
    leadId: "L1",
    wardCode: null,
    block,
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
}

function view(block: IntakeBlock) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <IntakeProvider value={controllerFor(block)}>
        <ResultPanel />
      </IntakeProvider>
    </NextIntlClientProvider>
  );
}

describe("ResultPanel of a landlord's paper", () => {
  const LOST = { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED", "OWNER_NOT_ELIGIBLE", "LEAD_ON_HOLD"] } as const;
  const reasons = () => screen.getAllByRole("listitem").map((item) => item.textContent);
  const readiness = { ...LOST, reasons: [...LOST.reasons] };
  const onPaper = ["The landlord's evidence no longer stands.", "The landlord can't be used as the owner now."];

  it("resultPanel_paperReasons_wordsOfPaper", () => {
    render(view({ status: "COMPLETED", ownerPath: "PAPER", paperOwner: { state: "WITHDRAWN" }, result: { propertyCode: "SV-HOU-001" }, readiness }));
    expect(reasons().slice(0, 2)).toEqual(onPaper);
    expect(reasons()[2]).toBe(en.InventoryIntake.readiness.reasons.LEAD_ON_HOLD);
  });

  it("resultPanel_paperEarlierResult_wordsOfPaper", () => {
    render(view({ status: "DRAFT", ownerPath: "PAPER", paperOwner: { state: "NONE" }, earlierResult: { propertyCode: "SV-HOU-001" }, readiness }));
    expect(screen.getByText("SV-HOU-001")).toBeTruthy();
    expect(reasons().slice(0, 2)).toEqual(onPaper);
  });

  it("resultPanel_accountReasons_wordsOfToday", () => {
    const { OWNER_NOT_CONFIRMED, OWNER_NOT_ELIGIBLE, LEAD_ON_HOLD } = en.InventoryIntake.readiness.reasons;
    for (const path of [{}, { ownerPath: "ACCOUNT" }, { ownerPath: null }] as const) {
      const { unmount } = render(view({ status: "COMPLETED", result: { propertyCode: "SV-HOU-001" }, readiness, ...path }));
      expect(reasons()).toEqual([OWNER_NOT_CONFIRMED, OWNER_NOT_ELIGIBLE, LEAD_ON_HOLD]);
      unmount();
    }
  });
});

describe("ResultPanel unit stops (property-create SV-301)", () => {
  it("resultPanel_propertyAndUnitStops_showTheirLabels: each stopped unit reads its stop as words", () => {
    render(view(stopped));

    expect(screen.getByText("P101: Stopped for the whole property")).toBeTruthy();
    expect(screen.getByText("P102: Stopped for this unit")).toBeTruthy();
  });

  it("resultPanel_stopLabels_nameNoLead: neither stop label names a lead", () => {
    render(view(stopped));

    const lines = screen.getAllByRole("listitem").map((item) => item.textContent ?? "");
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toMatch(/^P10[12]: \S/);
      expect(line).not.toMatch(/lead/i);
    }
  });
});
