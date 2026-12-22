import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, createElement, type ReactElement } from "react";
import { expect, vi } from "vitest";
import type { ApiResult } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import { viewerOf } from "@/features/workspace";
import en from "@/i18n/messages/en.json";

import type { SurveyAppointment } from "../../types";
import { SurveyCallsProvider } from "./survey-calls-context";
import { type SurveyPanelController, SurveyPanelProvider } from "./survey-panel-context";

/** A refusal that keeps the dialog open and reloads the lead (spec 6.7). */
export const REFUSED: ApiResult<never> = {
  ok: false,
  kind: "http",
  status: 409,
  code: "CONCURRENT_MODIFICATION",
  fieldErrors: [],
};

const PLACE = { addressText: "1 Bạch Đằng", wardCode: "20194" };

/** Scheduled for tomorrow with Lan, who took it over from Hoa: both can be the performer of its visit. */
export const APPOINTMENT: NonNullable<SurveyAppointment> = {
  id: "A-1",
  version: 3,
  status: "SCHEDULED",
  startAt: new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 86_400_000).toISOString(),
  durationMinutes: 60,
  surveyorUserId: "u-lan",
  surveyorName: "Lan Nguyen",
  holders: [
    { userId: "u-hoa", name: "Hoa Le" },
    { userId: "u-lan", name: "Lan Nguyen" },
  ],
  meetingLocation: PLACE,
  leadLocation: PLACE,
};

/** Renders a survey dialog as the lead page of a Sale leader does. */
export function renderSurveyDialog(dialog: ReactElement): void {
  // jsdom has the dialog element but not its methods, and no scrolling (a refusal scrolls to its message).
  Element.prototype.scrollIntoView = () => undefined;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
  tabDrafts.resetFor(null);
  const panel: Partial<SurveyPanelController> = {
    userId: "u-leader",
    leadId: "L-1",
    lead: { id: "L-1", status: "SURVEY_SCHEDULED", assignedUserId: "u-lan", assignedUserName: "Lan Nguyen" },
    version: 4,
    viewer: viewerOf(["SALE_LEADER"]),
    setBusy: vi.fn(),
    reload: vi.fn(async () => true),
    applySurveyResult: vi.fn(),
    leaveToList: vi.fn(),
  };
  const calls = {
    getLeadSurvey: vi.fn(),
    listWards: vi.fn(async () => ({
      ok: true as const,
      status: 200,
      replayed: false,
      data: [
        { code: "20194", name: "Hải Châu", type: "WARD" as const },
        { code: "20285", name: "Ngũ Hành Sơn", type: "WARD" as const },
      ],
    })),
  };
  const inPanel = createElement(
    SurveyPanelProvider,
    { value: panel as SurveyPanelController },
    createElement(SurveyCallsProvider, { value: calls }, dialog),
  );
  const intl: ComponentProps<typeof NextIntlClientProvider> = {
    locale: "en",
    messages: en,
    timeZone: "Asia/Ho_Chi_Minh",
    children: inPanel,
  };
  render(createElement(NextIntlClientProvider, intl));
}

export const selectOf = (name: RegExp): HTMLSelectElement => screen.getByRole("combobox", { name }) as HTMLSelectElement;
export const boxOf = (name: RegExp): HTMLInputElement => screen.getByRole("checkbox", { name }) as HTMLInputElement;
export const fill = (name: RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
};

/** Presses the submit button of the dialog and waits until `send` was called `times` times and the form is free again. */
export async function submitted(send: (...args: never[]) => unknown, times: number): Promise<void> {
  const button = document.querySelector("button[type=submit]") as HTMLButtonElement;
  fireEvent.click(button);
  // Longer than the default second: the whole suite running at once slows these dialogs down.
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(times), { timeout: 4_000 });
  await vi.waitFor(() => expect(button.disabled).toBe(false), { timeout: 4_000 });
}
