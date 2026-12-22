import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("../../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/surveys-api")>()),
  changeAppointment: vi.fn(),
  checkOverlaps: vi.fn(async () => ({ ok: true, status: 200, replayed: false, data: { overlaps: [] } })),
}));

import { changeAppointment } from "../../services/surveys-api";

import { ChangeDialog } from "./change-dialog";
import { APPOINTMENT, fill, REFUSED, renderSurveyDialog, selectOf, submitted } from "./survey-dialog.test-support";

it("after a refused save, shows the duration and the ward that the next save sends", async () => {
  vi.mocked(changeAppointment).mockResolvedValue(REFUSED);
  renderSurveyDialog(<ChangeDialog appointment={APPOINTMENT} onClose={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByRole("option", { name: "Ngũ Hành Sơn" });
  fireEvent.change(selectOf(/Duration/), { target: { value: "90" } });
  fireEvent.change(selectOf(/Ward/), { target: { value: "20285" } });
  fill(/Reason for the change/, "The owner asked for more time");
  await submitted(changeAppointment, 1);
  const shown = { duration: selectOf(/Duration/).value, ward: selectOf(/Ward/).value };

  await submitted(changeAppointment, 2);
  const body = vi.mocked(changeAppointment).mock.lastCall?.[1];
  const sent = { duration: String(body?.durationMinutes), ward: body?.meetingLocation?.wardCode };
  expect({ shown, sent }).toEqual({ shown: { duration: "90", ward: "20285" }, sent: { duration: "90", ward: "20285" } });
});
