import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import type { SurveyAppointment } from "../../types";

import { BookDialog } from "./book-dialog";
import { CancelDialog } from "./cancel-dialog";
import { ChangeDialog } from "./change-dialog";
import { RequalifyDialog } from "./requalify-dialog";
import { SurveyCallsProvider } from "./survey-calls-context";
import { type SurveyPanelController, SurveyPanelProvider } from "./survey-panel-context";
import { VisitDialog } from "./visit-dialog";

const m = en.OwnerLeads.survey;
const APPOINTMENT = {
  id: "A1",
  appointmentNo: 1,
  status: "SCHEDULED",
  version: 1,
  startAt: "2099-01-01T03:00:00Z",
  endAt: "2099-01-01T04:00:00Z",
  surveyorUserId: "u-2",
  surveyorName: "Chi Sale",
  holders: [
    { userId: "u-1", name: "Anh Leader" },
    { userId: "u-2", name: "Chi Sale" },
  ],
} as unknown as NonNullable<SurveyAppointment>;

const PANEL: SurveyPanelController = {
  userId: "u-1",
  leadId: "L1",
  lead: { id: "L1", status: "CONTACTED", version: 3 } as SurveyPanelController["lead"],
  version: 3,
  viewer: { access: "ALL", canHoldLeads: true, isAdmin: false, tabs: ["mine"] } as unknown as SurveyPanelController["viewer"],
  survey: { state: "ready", block: {} as never },
  reloadSurvey: async () => undefined,
  applySurveyResult: () => undefined,
  applyChecklistStarted: () => undefined,
  reload: async () => true,
  busy: false,
  setBusy: () => undefined,
  leaveToList: () => undefined,
};
const CALLS = {
  getLeadSurvey: async () => ({ ok: false, kind: "network" }) as const,
  listWards: async () => ({ ok: false, kind: "network" }) as never,
};

const page = (dialog: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <SurveyPanelProvider value={PANEL}>
      <SurveyCallsProvider value={CALLS}>{dialog}</SurveyCallsProvider>
    </SurveyPanelProvider>
  </NextIntlClientProvider>
);
/** Opens the dialog; what it gives back shows it again as a newer read of the page does. */
async function open(dialog: ReactNode) {
  const { rerender } = render(page(dialog));
  await act(async () => undefined);
  return (newer: ReactNode) => act(async () => rerender(page(newer)));
}
const choice = (label: string) => screen.getByLabelText(new RegExp(`^${label}`), { selector: "select" }) as HTMLSelectElement;
const box = () => screen.getByRole("checkbox") as HTMLInputElement;
/** Why a tick was taken off: in the page before it has text, so that a screen reader reads the text out. */
const note = () => document.querySelector('p[role="status"]');
const pick = (label: string, value: string) => fireEvent.change(choice(label), { target: { value } });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
/** The dialog refused the press itself and says so on a field. */
const refused = () => expect(document.querySelectorAll('[aria-invalid="true"]').length).toBeGreaterThan(0);

beforeAll(() => {
  // jsdom has the dialog element but not its methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

// A dialog shows what its next press sends, also after an error. Each press here is refused for a field left empty.
describe("the survey dialogs after an error", () => {
  beforeEach(() => {
    tabDrafts.resetFor(null);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("no request leaves this test"))));
  });
  afterEach(() => void vi.unstubAllGlobals());
  const done = { onClose: () => undefined, onSaved: () => undefined };

  it("cancelDialog_keepsTheReason", async () => {
    await open(<CancelDialog appointment={APPOINTMENT} {...done} />);
    pick(m.cancelDialog.reason, "OTHER");
    await press(m.form.save);
    refused();
    expect(choice(m.cancelDialog.reason).value).toBe("OTHER");
  });

  it("changeDialog_keepsTheDuration", async () => {
    await open(<ChangeDialog appointment={APPOINTMENT} {...done} />);
    pick(m.form.duration, "90");
    await press(m.form.save);
    refused();
    expect(choice(m.form.duration).value).toBe("90");
  });

  it("bookDialog_keepsTheDurationAndTheOwnersWord", async () => {
    await open(<BookDialog kind="FIRST" leadPlace={{ addressText: "1 Le Loi", wardCode: "", latitude: null, longitude: null }} {...done} />);
    pick(m.form.duration, "90");
    fireEvent.click(box());
    await press(m.form.save);
    refused();
    expect([choice(m.form.duration).value, box().checked]).toEqual(["90", true]);
  });

  it("bookDialog_theLeadsPlaceChanges_theOwnersWordIsTickedAgain", async () => {
    const at = (addressText: string) => (
      <BookDialog kind="FIRST" leadPlace={{ addressText, wardCode: "", latitude: null, longitude: null }} {...done} />
    );
    const read = await open(at("1 Le Loi"));
    fireEvent.click(box());
    await press(m.form.save);
    refused();
    await read(at("1 Le Loi"));
    expect([box().checked, note()?.textContent]).toEqual([true, ""]);

    await read(at("2 Tran Phu"));
    // Typing in another field does not take the reason away.
    pick(m.form.duration, "90");
    expect([box().checked, note()?.textContent]).toEqual([false, m.form.ownerConfirmedAgain]);
    expect(box().getAttribute("aria-describedby")).toBe(note()?.id);
    expect(screen.getByRole("region", { name: m.form.summary }).textContent).toContain(m.confirmation.notConfirmed);
    fireEvent.click(box());
    expect([box().checked, note()?.textContent]).toEqual([true, ""]);
  });

  it("requalifyDialog_theConsequenceChanges_theConfirmationIsTickedAgain", async () => {
    const at = (held: boolean) => <RequalifyDialog target={{ checklistId: "C1", expectedVersion: 2 }} read held={held} {...done} />;
    const read = await open(at(false));
    fireEvent.click(box());
    await press(m.requalifyDialog.submit);
    refused();
    await read(at(false));
    expect([box().checked, note()?.textContent]).toEqual([true, ""]);
    await read(at(true));
    expect([box().checked, note()?.textContent]).toEqual([false, m.requalifyDialog.confirmAgain]);
    expect(box().getAttribute("aria-describedby")).toBe(note()?.id);
  });

  it("visitDialog_keepsThePerson", async () => {
    await open(<VisitDialog appointment={APPOINTMENT} {...done} />);
    pick(m.visitDialog.performer, "u-1");
    await press(m.form.save);
    refused();
    expect(choice(m.visitDialog.performer).value).toBe("u-1");
  });

  it("requalifyDialog_keepsTheKindAndTheConfirmation", async () => {
    await open(<RequalifyDialog target={{ checklistId: "C1", expectedVersion: 2 }} read held={false} {...done} />);
    const kind = choice(m.requalifyDialog.kind).options[1].value;
    pick(m.requalifyDialog.kind, kind);
    fireEvent.click(box());
    await press(m.requalifyDialog.submit);
    refused();
    expect([choice(m.requalifyDialog.kind).value, box().checked]).toEqual([kind, true]);
  });
});
