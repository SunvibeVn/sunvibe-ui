import { fireEvent, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { expect, it, vi } from "vitest";
import { vietnamDate } from "@/lib/format/vietnam-time";

vi.mock("../../services/checklists-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/checklists-api")>()),
  requalifyChecklist: vi.fn(),
}));

import { requalifyChecklist } from "../../services/checklists-api";

import { RequalifyDialog } from "./requalify-dialog";
import { boxOf, fill, REFUSED, renderSurveyDialog, selectOf, submitted } from "./survey-dialog.test-support";

/** The dialog as the page holds it; `hold` is a reload that finds the lead put on hold meanwhile. */
let hold: () => void = () => undefined;
function Page() {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    hold = () => setHeld(true);
  }, []);
  return (
    <RequalifyDialog
      target={{ checklistId: "C-1", expectedVersion: 2 }}
      read
      held={held}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />
  );
}

async function refusedMark(meanwhile: () => void = () => undefined) {
  vi.mocked(requalifyChecklist)
    .mockReset()
    .mockImplementation(async () => {
      meanwhile();
      return REFUSED;
    });
  renderSurveyDialog(<Page />);
  fireEvent.change(selectOf(/What is wrong/), { target: { value: "HAZARD" } });
  fill(/What happened/, "The stairs gave way");
  fill(/Who or what reported it/, "The owner");
  fill(/What it affects/, "The whole house");
  fill(/Date the source confirmed it/, vietnamDate(new Date().toISOString()));
  fireEvent.click(boxOf(/I confirm/));
  await submitted(requalifyChecklist, 1);
}

it("after a refused save, shows the reason that the next save sends", async () => {
  await refusedMark();
  const shown = selectOf(/What is wrong/).value;

  await submitted(requalifyChecklist, 2);
  const sent = vi.mocked(requalifyChecklist).mock.lastCall?.[1].reasonKind;
  expect({ shown, sent }).toEqual({ shown: "HAZARD", sent: "HAZARD" });
});

it("after a refused save, a confirmation that still counts is still ticked", async () => {
  await refusedMark();
  const shown = boxOf(/I confirm/).checked;

  // A box that is not confirmed would refuse this save on the page.
  await submitted(requalifyChecklist, 2);
  expect(shown).toBe(true);
});

it("asks for the confirmation again when the refused save finds the lead on hold", async () => {
  await refusedMark(() => hold());
  expect(boxOf(/I confirm: the lead stays on hold/).checked).toBe(false);

  fireEvent.click(document.querySelector("button[type=submit]") as HTMLButtonElement);
  expect(await screen.findByText("Tick this box to go on.")).toBeTruthy();
  expect(requalifyChecklist).toHaveBeenCalledTimes(1);
});
