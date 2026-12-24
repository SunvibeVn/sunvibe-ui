import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { IntakeBlock } from "../types";

// The edge only: every command of these steps fails, so no request leaves the test.
vi.mock("../services/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/intake-api")>()),
  addSuspension: vi.fn(),
  putAvailability: vi.fn(),
  putSelection: vi.fn(),
  putTarget: vi.fn(),
}));

import { addSuspension, putAvailability, putSelection, putTarget } from "../services/intake-api";

import { AvailabilityStep } from "./availability-step";
import { IntakeProvider } from "./intake-context";
import { SelectionStep } from "./selection-step";
import { SuspensionsPanel } from "./suspensions-panel";
import { TargetStep } from "./target-step";

const m = en.InventoryIntake;
const FAILED: ApiResult<never> = { ok: false, kind: "network" };

const BLOCK: IntakeBlock = {
  status: "DRAFT",
  version: 0,
  selection: { spaceIds: ["S1", "S2"] },
  source: {
    rentalScope: "PARTS",
    spaces: [
      { spaceId: "S1", code: "P101" },
      { spaceId: "S2", code: "P102" },
      { spaceId: "S3", code: "P103" },
    ],
  },
  readiness: { units: [{ unitId: "U1", unitCode: "A-101" }] },
};

function renderIntake(step: ReactNode, viewer = { assignee: true, manager: false }) {
  const controller = (block: IntakeBlock) => ({
    leadId: "L1",
    wardCode: null,
    block,
    viewer,
    epoch: 0,
    busy: false,
    setBusy: vi.fn(),
    reload: vi.fn(async () => undefined),
    apply: vi.fn(),
    leave: vi.fn(),
    notify: vi.fn(),
  });
  const at = (block: IntakeBlock) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <IntakeProvider value={controller(block)}>{step}</IntakeProvider>
    </NextIntlClientProvider>
  );
  const { rerender } = render(at(BLOCK));
  /** The page has read the block again. */
  return (block: IntakeBlock) => rerender(at(block));
}

const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const select = (scope: HTMLElement, name: RegExp) => within(scope).getByRole("combobox", { name }) as HTMLSelectElement;
const pick = (field: HTMLSelectElement, value: string) => fireEvent.change(field, { target: { value } });

// A form shows what its next press sends, also after an error.
describe("the steps of the intake after an error", () => {
  beforeEach(() => {
    for (const call of [addSuspension, putAvailability, putSelection, putTarget]) vi.mocked(call).mockReset().mockResolvedValue(FAILED);
  });

  it("selectionStep_keepsTheParts", async () => {
    renderIntake(<SelectionStep mode="act" />);
    const boxes = () => screen.getAllByRole("checkbox").map((box) => (box as HTMLInputElement).checked);
    fireEvent.click(screen.getByRole("checkbox", { name: "P103" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "P101" }));
    await press(m.selection.save);
    expect(putSelection).toHaveBeenCalledTimes(1);
    expect(boxes()).toEqual([false, true, true]);
  });

  it("targetStep_keepsTheMainPart", async () => {
    renderIntake(<TargetStep mode="act" />);
    fireEvent.click(screen.getByRole("radio", { name: m.target.create }));
    const main = () => select(document.body, new RegExp(m.target.canonical));
    pick(main(), "S2");
    await press(m.target.save);
    expect(putTarget).toHaveBeenCalledTimes(1);
    expect(main().value).toBe("S2");
    expect((screen.getByRole("radio", { name: m.target.create }) as HTMLInputElement).checked).toBe(true);
  });

  it("targetStep_aNewPropertyIsNoLongerOffered_theLinkIsShownAndNothingElseIsSent", async () => {
    const read = renderIntake(<TargetStep mode="act" />);
    fireEvent.click(screen.getByRole("radio", { name: m.target.create }));
    pick(select(document.body, new RegExp(m.target.canonical)), "S2");
    await press(m.target.save);
    vi.mocked(putTarget).mockClear();
    read({ ...BLOCK, version: 1, forcedPropertyCode: "P-0007" });
    expect(screen.getAllByRole("radio").map((radio) => (radio as HTMLInputElement).checked)).toEqual([true]);
    expect(screen.queryByRole("combobox", { name: new RegExp(m.target.canonical) })).toBeNull();
    await press(m.target.save);
    expect(putTarget).not.toHaveBeenCalled();
    expect(screen.getByText(m.target.problems.property)).toBeTruthy();
  });

  it("availabilityStep_keepsTheStates", async () => {
    renderIntake(<AvailabilityStep mode="act" />);
    const states = () => screen.getAllByRole("combobox") as HTMLSelectElement[];
    pick(states()[0], "VACANT");
    pick(states()[1], "OCCUPIED");
    // The notes are empty: the step refuses the save itself.
    await press(m.availability.save);
    expect(putAvailability).not.toHaveBeenCalled();
    expect(states().map(({ value }) => value)).toEqual(["VACANT", "OCCUPIED"]);
  });

  it("suspensionsPanel_keepsTheUnit", async () => {
    renderIntake(<SuspensionsPanel />, { assignee: false, manager: true });
    const unit = () => select(document.body, new RegExp(m.suspensions.appliesTo));
    pick(unit(), "U1");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Waiting for the owner" } });
    await press(m.suspensions.add);
    expect(addSuspension).toHaveBeenCalledTimes(1);
    expect(unit().value).toBe("U1");
  });

  it("suspensionsPanel_theUnitIsGoneFromANewerRead_staysTheOneShownAndSent", async () => {
    const read = renderIntake(<SuspensionsPanel />, { assignee: false, manager: true });
    const unit = () => select(document.body, new RegExp(m.suspensions.appliesTo));
    pick(unit(), "U1");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Waiting for the owner" } });
    read({ ...BLOCK, version: 1, readiness: { units: [] } });
    expect(unit().selectedOptions[0].textContent).toBe("A-101");
    const hint = document.getElementById(unit().getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(m.suspensions.unitGone.replace("{unit}", "A-101"));
    await press(m.suspensions.add);
    expect(vi.mocked(addSuspension).mock.calls[0][1]).toMatchObject({ unitId: "U1" });
  });
});
