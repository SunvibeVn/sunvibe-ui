import { fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("../../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/surveys-api")>()),
  cancelAppointment: vi.fn(),
}));

import { cancelAppointment } from "../../services/surveys-api";

import { CancelDialog } from "./cancel-dialog";
import { APPOINTMENT, REFUSED, renderSurveyDialog, selectOf, submitted } from "./survey-dialog.test-support";

it("after a refused save, shows the cancel reason that the next save sends", async () => {
  vi.mocked(cancelAppointment).mockResolvedValue(REFUSED);
  renderSurveyDialog(<CancelDialog appointment={APPOINTMENT} onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.change(selectOf(/Cancel reason/), { target: { value: "OWNER_ABSENT" } });
  await submitted(cancelAppointment, 1);
  const shown = selectOf(/Cancel reason/).value;

  await submitted(cancelAppointment, 2);
  const sent = vi.mocked(cancelAppointment).mock.lastCall?.[1].cancelReason;
  expect({ shown, sent }).toEqual({ shown: "OWNER_ABSENT", sent: "OWNER_ABSENT" });
});
