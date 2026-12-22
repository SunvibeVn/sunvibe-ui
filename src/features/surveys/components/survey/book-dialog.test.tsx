import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { instantToLocalInput } from "@/lib/format/vietnam-time";

vi.mock("../../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/surveys-api")>()),
  bookSurvey: vi.fn(),
  checkOverlaps: vi.fn(async () => ({ ok: true, status: 200, replayed: false, data: { overlaps: [] } })),
}));

import { bookSurvey } from "../../services/surveys-api";

import { placeOf } from "../../lib/survey/appointment-view";

import { BookDialog } from "./book-dialog";
import { APPOINTMENT, boxOf, fill, REFUSED, renderSurveyDialog, selectOf, submitted } from "./survey-dialog.test-support";

async function refusedBooking() {
  vi.mocked(bookSurvey).mockReset().mockResolvedValue(REFUSED);
  renderSurveyDialog(
    <BookDialog kind="FIRST" leadPlace={placeOf(APPOINTMENT.leadLocation)} onClose={vi.fn()} onSaved={vi.fn()} />,
  );
  await screen.findByRole("option", { name: "Ngũ Hành Sơn" });
  fill(/^Start/, instantToLocalInput(APPOINTMENT.startAt ?? ""));
  fireEvent.change(selectOf(/Ward/), { target: { value: "20285" } });
  fill(/Why meet at another place/, "The owner works there");
  fireEvent.click(boxOf(/Owner confirmed/));
  await submitted(bookSurvey, 1);
}

it("after a refused save, shows the duration and the ward that the next save sends", async () => {
  await refusedBooking();
  const shown = { duration: selectOf(/Duration/).value, ward: selectOf(/Ward/).value };

  await submitted(bookSurvey, 2);
  const body = vi.mocked(bookSurvey).mock.lastCall?.[1];
  const sent = { duration: String(body?.durationMinutes), ward: body?.meetingLocation?.wardCode };
  expect({ shown, sent }).toEqual({ shown: { duration: "60", ward: "20285" }, sent: { duration: "60", ward: "20285" } });
});

it("after a refused save, shows the owner's confirmation as the next save sends it", async () => {
  await refusedBooking();
  const shown = boxOf(/Owner confirmed/).checked;

  await submitted(bookSurvey, 2);
  const sent = vi.mocked(bookSurvey).mock.lastCall?.[1].ownerConfirmed;
  expect({ shown, sent }).toEqual({ shown: true, sent: true });
});
