import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { IntakeBlock } from "../types";

// The edge only: every command of these steps fails, so no request leaves the test.
vi.mock("../services/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/intake-api")>()),
  addSuspension: vi.fn(),
  putTarget: vi.fn(),
  searchInventory: vi.fn(),
}));

import { addSuspension, putTarget, searchInventory } from "../services/intake-api";

import { IntakeProvider } from "./intake-context";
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

/**
 * The page around a step. Its command lock draws the step again, as the real page does; an empty function in its place
 * would leave on screen what React's reset of the form shows, a fault nobody sees.
 */
function Page({ block, viewer, children }: { block: IntakeBlock; viewer: { assignee: boolean; manager: boolean }; children: ReactNode }) {
  const [busy, setLock] = useState(false);
  const setBusy = useCallback((_source: string, next: boolean) => setLock(next), []);
  const nothing = () => undefined;
  const controller = {
    leadId: "L1",
    wardCode: null,
    block,
    viewer,
    epoch: 0,
    busy,
    setBusy,
    reload: async () => undefined,
    apply: nothing,
    leave: nothing,
    notify: nothing,
    visit: () => 0,
  };
  return <IntakeProvider value={controller}>{children}</IntakeProvider>;
}

function renderIntake(step: ReactNode, viewer = { assignee: true, manager: false }) {
  const at = (block: IntakeBlock) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Page block={block} viewer={viewer}>
        {step}
      </Page>
    </NextIntlClientProvider>
  );
  const { rerender } = render(at(BLOCK));
  /** The page has read the block again. */
  return (block: IntakeBlock) => rerender(at(block));
}

const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const select = (scope: HTMLElement, name: RegExp) => within(scope).getByRole("combobox", { name }) as HTMLSelectElement;
const pick = (field: HTMLSelectElement, value: string) => fireEvent.change(field, { target: { value } });

// A form shows what its next press sends, also when a newer read no longer offers the choice.
describe("the steps of the intake after a newer read", () => {
  beforeEach(() => {
    for (const call of [addSuspension, putTarget, searchInventory]) vi.mocked(call).mockReset().mockResolvedValue(FAILED);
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

  const found = (propertyId: string, propertyCode: string) =>
    ({ ok: true, status: 200, replayed: false, data: { items: [{ propertyId, propertyCode, units: [{ unitId: `${propertyId}-U1`, unitCode: "A-101" }, { unitId: `${propertyId}-U2`, unitCode: "A-102" }] }], page: 0, size: 20, totalElements: 1 } }) as never;
  async function pickFound(code: string) {
    fireEvent.change(screen.getByRole("textbox", { name: m.search.propertyCode }), { target: { value: code } });
    await press(m.search.submit);
    await press(m.search.pick);
  }

  it("targetStep_aNewerReadNamesAnotherProperty_theOnePickedBeforeIsNotSent", async () => {
    vi.mocked(searchInventory).mockResolvedValueOnce(found("H1", "P-0001")).mockResolvedValueOnce(found("H7", "P-0007"));
    const read = renderIntake(<TargetStep mode="act" />);
    fireEvent.click(screen.getByRole("radio", { name: m.target.link }));
    await pickFound("P-0001");
    for (const [index, unit] of ["H1-U1", "H1-U2"].entries()) pick(screen.getAllByRole("combobox")[index] as HTMLSelectElement, unit);

    read({ ...BLOCK, version: 1, forcedPropertyCode: "P-0007" });
    expect(screen.queryAllByRole("combobox")).toEqual([]);
    expect((screen.getByRole("textbox", { name: m.search.propertyCode }) as HTMLInputElement).value).toBe("P-0007");
    await press(m.target.save);
    expect(putTarget).not.toHaveBeenCalled();
    expect(screen.getByText(m.target.problems.property)).toBeTruthy();

    await pickFound("P-0007");
    for (const [index, unit] of ["H7-U1", "H7-U2"].entries()) pick(screen.getAllByRole("combobox")[index] as HTMLSelectElement, unit);
    await press(m.target.save);
    expect(vi.mocked(putTarget).mock.calls.map(([, body]) => body)).toMatchObject([{ mode: "LINK", propertyId: "H7", expectedVersion: 1 }]);
  });

  it("targetStep_aNewerReadBindsNothing_thePickedPropertyStays", async () => {
    vi.mocked(searchInventory).mockResolvedValueOnce(found("H1", "P-0001"));
    const read = renderIntake(<TargetStep mode="act" />);
    fireEvent.click(screen.getByRole("radio", { name: m.target.link }));
    await pickFound("P-0001");
    pick(screen.getAllByRole("combobox")[0] as HTMLSelectElement, "H1-U1");
    read({ ...BLOCK, version: 1 });
    expect((screen.getAllByRole("combobox")[0] as HTMLSelectElement).value).toBe("H1-U1");
  });

  it("targetStep_nothingChosenAndOnlyTheLinkIsLeft_theLinkIsShownAsChosen", () => {
    const read = renderIntake(<TargetStep mode="act" />);
    const chosen = () => screen.getAllByRole("radio").map((radio) => (radio as HTMLInputElement).checked);
    expect(chosen()).toEqual([false, false]);
    read({ ...BLOCK, version: 1, forcedPropertyCode: "P-0007" });
    expect(chosen()).toEqual([true]);
  });

  it("suspensionsPanel_theUnitIsGoneFromANewerRead_staysTheOneShownAndSent", async () => {
    const read = renderIntake(<SuspensionsPanel />, { assignee: false, manager: true });
    const unit = () => select(document.body, new RegExp(m.suspensions.appliesTo));
    pick(unit(), "U1");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Waiting for the owner" } });
    await press(m.suspensions.add);
    read({ ...BLOCK, version: 1, readiness: { units: [] } });
    expect(unit().selectedOptions[0].textContent).toBe("A-101");
    const hint = document.getElementById(unit().getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(m.suspensions.unitGone.replace("{unit}", "A-101"));
    await press(m.suspensions.add);
    expect(vi.mocked(addSuspension).mock.calls.map(([, body]) => body.unitId)).toEqual(["U1", "U1"]);
  });

  it("suspensionsPanel_theWholeLeadIsChosenAfterTheUnitIsGone_theFieldStaysAndSaysSo", async () => {
    const read = renderIntake(<SuspensionsPanel />, { assignee: false, manager: true });
    const unit = () => select(document.body, new RegExp(m.suspensions.appliesTo));
    pick(unit(), "U1");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Waiting for the owner" } });
    read({ ...BLOCK, version: 1, readiness: { units: [] } });
    pick(unit(), "");
    expect([...unit().options].map((option) => option.textContent)).toEqual([m.suspensions.wholeLead, "A-101"]);
    expect([unit().value, unit().getAttribute("aria-describedby")]).toEqual(["", null]);
    await press(m.suspensions.add);
    expect(vi.mocked(addSuspension).mock.calls[0][1]).not.toHaveProperty("unitId");
    pick(unit(), "U1");
    await press(m.suspensions.add);
    expect(vi.mocked(addSuspension).mock.calls[1][1]).toMatchObject({ unitId: "U1" });
  });
});
