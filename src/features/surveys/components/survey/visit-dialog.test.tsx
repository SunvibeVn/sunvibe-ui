import { fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { vietnamDate } from "@/lib/format/vietnam-time";

vi.mock("../../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/surveys-api")>()),
  recordVisit: vi.fn(),
}));

import { recordVisit } from "../../services/surveys-api";

import { APPOINTMENT, fill, REFUSED, renderSurveyDialog, selectOf, submitted } from "./survey-dialog.test-support";
import { VisitDialog } from "./visit-dialog";

const performer = () => selectOf(/Who reached the property/);

it("after a refused save, shows the performer that the next save sends", async () => {
  vi.mocked(recordVisit).mockResolvedValue(REFUSED);
  renderSurveyDialog(<VisitDialog appointment={APPOINTMENT} onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.change(performer(), { target: { value: "u-hoa" } });
  fill(/Visit note/, "Measured every room");
  fill(/Reason for the record/, "Lan was ill");
  fill(/Date of the confirmation/, vietnamDate(new Date().toISOString()));
  fill(/How it was confirmed/, "Hoa told me by phone");
  await submitted(recordVisit, 1);
  const shown = performer().value;

  await submitted(recordVisit, 2);
  const sent = vi.mocked(recordVisit).mock.lastCall?.[1].performedByUserId;
  expect({ shown, sent }).toEqual({ shown: "u-hoa", sent: "u-hoa" });
});
