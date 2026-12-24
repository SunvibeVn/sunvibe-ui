import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";
import { instantToLocalInput } from "@/lib/format/vietnam-time";

import type { SurveyAppointment } from "../../types";

// The edge only: a booking the test answers itself; no overlap is read.
vi.mock("../../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/surveys-api")>()),
  bookSurvey: vi.fn(),
  checkOverlaps: vi.fn(async () => ({ ok: false, kind: "network" })),
}));

import { bookSurvey } from "../../services/surveys-api";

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
  lead: { id: "L1", status: "CONTACTED", version: 3, assignedUserId: "u-2", assignedUserName: "Chi Sale" } as SurveyPanelController["lead"],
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

const page = (dialog: ReactNode, panel = PANEL) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <SurveyPanelProvider value={panel}>
      <SurveyCallsProvider value={CALLS}>{dialog}</SurveyCallsProvider>
    </SurveyPanelProvider>
  </NextIntlClientProvider>
);
/** Opens the dialog; what it gives back shows it again as a newer read of the page does. */
async function open(dialog: ReactNode) {
  const { rerender } = render(page(dialog));
  await act(async () => undefined);
  return (newer: ReactNode, panel = PANEL) => act(async () => rerender(page(newer, panel)));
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
  // jsdom has no layout to scroll, and the dialog element without its methods.
  Element.prototype.scrollIntoView = () => undefined;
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

  it("bookDialog_theLeadIsReassigned_theOwnersWordIsTickedAgain", async () => {
    const dialog = <BookDialog kind="FIRST" leadPlace={{ addressText: "1 Le Loi", wardCode: "W1", latitude: null, longitude: null }} {...done} />;
    vi.mocked(bookSurvey).mockResolvedValue({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    const read = await open(dialog);
    const tomorrow = instantToLocalInput(new Date(Date.now() + 86_400_000).toISOString());
    fireEvent.change(screen.getByLabelText(new RegExp(`^${m.form.start.replace(/[()]/g, "\\$&")}`)), { target: { value: tomorrow } });
    fireEvent.click(box());
    await press(m.form.save);
    const onTop = () => screen.getByRole("alert").textContent;
    await read(dialog);
    expect([box().checked, note()?.textContent]).toEqual([true, ""]);
    expect(onTop()).not.toContain(m.form.ownerConfirmedAgain);

    const lead = { ...PANEL.lead, version: 4, assignedUserId: "u-3", assignedUserName: "Anh Moi" };
    await read(dialog, { ...PANEL, version: 4, lead });
    // Typing in another field does not take the reason away.
    pick(m.form.duration, "90");
    expect([box().checked, note()?.textContent]).toEqual([false, m.form.ownerConfirmedAgain]);
    expect(box().getAttribute("aria-describedby")).toBe(note()?.id);
    // The box may be out of view, and Save books without the owner's word: the message on top says it too.
    expect(onTop()).toContain(m.form.ownerConfirmedAgain);
    await press(m.form.save);
    expect(vi.mocked(bookSurvey).mock.calls.map(([, body]) => body.ownerConfirmed)).toEqual([true, false]);

    fireEvent.click(box());
    expect([box().checked, note()?.textContent]).toEqual([true, ""]);
    expect(onTop()).not.toContain(m.form.ownerConfirmedAgain);
  });

  it("bookDialog_tickedAndTakenBack_leavesNoDraft", async () => {
    await open(<BookDialog kind="FIRST" leadPlace={{ addressText: "1 Le Loi", wardCode: "", latitude: null, longitude: null }} {...done} />);
    fireEvent.click(box());
    fireEvent.click(box());
    expect(tabDrafts.get({ userId: "u-1", leadId: "L1", form: "surveyBook" })).toBeUndefined();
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
    // The next press is refused at the box, which then has both the refusal and the reason.
    await press(m.requalifyDialog.submit);
    expect(box().getAttribute("aria-describedby")).toBe(`${box().id}-error ${note()?.id}`);
    // Nothing can be marked any more: the dialog says that, and asks for no tick.
    await read(<RequalifyDialog target={null} read held {...done} />);
    expect(note()?.textContent).toBe("");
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
