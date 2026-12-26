import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, type ReactNode, useCallback, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";
import { instantToLocalInput } from "@/lib/format/vietnam-time";

// The edge only: a booking the test answers itself; no overlap is read.
vi.mock("../../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/surveys-api")>()),
  bookSurvey: vi.fn(),
  checkOverlaps: vi.fn(async () => ({ ok: false, kind: "network" })),
}));

import { UNTICKED } from "../../lib/survey/booking-form";
import { bookSurvey } from "../../services/surveys-api";

import { BookDialog as TickedBookDialog } from "./book-dialog";
import { RequalifyDialog } from "./requalify-dialog";
import { SurveyCallsProvider } from "./survey-calls-context";
import { type SurveyPanelController, SurveyPanelProvider } from "./survey-panel-context";

const m = en.OwnerLeads.survey;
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
  olderChanges: { changes: [], hasOlder: false, older: "idle" },
  loadOlderChanges: () => undefined,
};
const CALLS = {
  getLeadSurvey: async () => ({ ok: false, kind: "network" }) as const,
  listWards: async () => ({ ok: false, kind: "network" }) as never,
};

/** The page's command lock: it draws the dialog again, as the real page does. An empty function would hide that. */
function Page({ panel, children }: { panel: SurveyPanelController; children: ReactNode }) {
  const [busy, setLock] = useState(false);
  const setBusy = useCallback((_source: string, next: boolean) => setLock(next), []);
  return <SurveyPanelProvider value={{ ...panel, busy, setBusy }}>{children}</SurveyPanelProvider>;
}
const page = (dialog: ReactNode, panel = PANEL) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <Page panel={panel}>
      <SurveyCallsProvider value={CALLS}>{dialog}</SurveyCallsProvider>
    </Page>
  </NextIntlClientProvider>
);
/** Opens the dialog; what it gives back shows it again as a newer read of the page does. */
async function open(dialog: ReactNode) {
  const { rerender } = render(page(dialog));
  await act(async () => undefined);
  return (newer: ReactNode, panel = PANEL) => act(async () => rerender(page(newer, panel)));
}
/** The dialog with its tick, which the survey section holds on the page. */
function BookDialog(props: Omit<ComponentProps<typeof TickedBookDialog>, "tick">) {
  return <TickedBookDialog {...props} tick={useState(UNTICKED)} />;
}
const choice = (label: string) => screen.getByLabelText(new RegExp(`^${label}`), { selector: "select" }) as HTMLSelectElement;
const box = () => screen.getByRole("checkbox") as HTMLInputElement;
/** Why a tick was taken off: in the page before it has text, so that a screen reader reads the text out. The overlap check has a line of its own, above it. */
const note = () => [...document.querySelectorAll('p[role="status"]')].at(-1);
const why = () => note()?.textContent ?? "";
const pick = (label: string, value: string) => fireEvent.change(choice(label), { target: { value } });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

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

// US-1 AC-5: the owner agreed to a visit by one surveyor.
describe("the booking dialog after a newer read", () => {
  beforeEach(() => {
    tabDrafts.resetFor(null);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("no request leaves this test"))));
  });
  afterEach(() => void vi.unstubAllGlobals());
  const done = { onClose: () => undefined, onSaved: () => undefined };

  it("bookDialog_theLeadIsReassigned_theOwnersWordIsAskedForAgain", async () => {
    const dialog = <BookDialog kind="FIRST" leadPlace={{ addressText: "1 Le Loi", wardCode: "W1", latitude: null, longitude: null }} {...done} />;
    vi.mocked(bookSurvey).mockResolvedValue({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    const read = await open(dialog);
    const tomorrow = instantToLocalInput(new Date(Date.now() + 86_400_000).toISOString());
    fireEvent.change(screen.getByLabelText(new RegExp(`^${m.form.start.replace(/[()]/g, "\\$&")}`)), { target: { value: tomorrow } });
    fireEvent.click(box());
    await press(m.form.save);
    const onTop = () => screen.getByRole("alert").textContent;
    await read(dialog);
    expect([box().checked, why()]).toEqual([true, ""]);
    expect(onTop()).not.toContain(m.form.ownerConfirmedAgain);

    const lead = { ...PANEL.lead, version: 4, assignedUserId: "u-3", assignedUserName: "Anh Moi" };
    await read(dialog, { ...PANEL, version: 4, lead });
    // Typing in another field does not take the reason away.
    pick(m.form.duration, "90");
    expect([box().checked, why()]).toEqual([false, m.form.ownerConfirmedAgain]);
    expect(box().getAttribute("aria-describedby")).toBe(note()?.id);
    // The box may be out of view, and Save books without the owner's word: the message on top says it too.
    expect(onTop()).toContain(m.form.ownerConfirmedAgain);
    await press(m.form.save);
    expect(vi.mocked(bookSurvey).mock.calls.map(([, body]) => body.ownerConfirmed)).toEqual([true, false]);

    fireEvent.click(box());
    expect([box().checked, why()]).toEqual([true, ""]);
    expect(onTop()).not.toContain(m.form.ownerConfirmedAgain);
  });

  it("bookDialog_theLeadIsReassignedBeforeAnythingIsSent_saysOnTopThatTheTickIsOff", async () => {
    const dialog = <BookDialog kind="FIRST" leadPlace={{ addressText: "1 Le Loi", wardCode: "W1", latitude: null, longitude: null }} {...done} />;
    const read = await open(dialog);
    const top = () => document.querySelector("form")?.firstElementChild?.textContent;
    fireEvent.click(box());
    expect(top()).not.toContain(m.form.ownerConfirmedAgain);
    await read(dialog, { ...PANEL, lead: { ...PANEL.lead, assignedUserId: "u-3" } });
    expect(box().checked).toBe(false);
    expect(top()).toContain(m.form.ownerConfirmedAgain);
  });

  it("bookDialog_tickedAndTakenBack_leavesNoDraft", async () => {
    await open(<BookDialog kind="FIRST" leadPlace={{ addressText: "1 Le Loi", wardCode: "", latitude: null, longitude: null }} {...done} />);
    fireEvent.click(box());
    expect(tabDrafts.get({ userId: "u-1", leadId: "L1", form: "surveyBook" })).toBeUndefined();
    fireEvent.click(box());
    expect(tabDrafts.get({ userId: "u-1", leadId: "L1", form: "surveyBook" })).toBeUndefined();
  });
});

describe("the requalify dialog after a newer read (SV-485)", () => {
  beforeEach(() => tabDrafts.resetFor(null));
  const dialog = (held: boolean, target: { checklistId: string; expectedVersion: number } | null = { checklistId: "C1", expectedVersion: 4 }) => (
    <RequalifyDialog target={target} read held={held} onClose={() => undefined} onSaved={() => undefined} />
  );

  it("requalifyDialog_theLeadIsHeldMeanwhile_theTickIsOff_andTheDialogSaysWhy", async () => {
    const read = await open(dialog(false));
    const top = () => document.querySelector("form")?.firstElementChild?.textContent;
    const again = m.requalifyDialog.confirmAgain;
    fireEvent.click(box());
    expect([box().checked, why()]).toEqual([true, ""]);

    await read(dialog(true));
    expect([box().checked, why()]).toEqual([false, again]);
    expect(box().getAttribute("aria-describedby")).toBe(note()?.id);
    // The box may be out of view.
    expect(top()).toContain(again);

    fireEvent.click(box());
    expect([box().checked, why()]).toEqual([true, ""]);
    expect(top()).not.toContain(again);
  });

  it("requalifyDialog_thePassCanNoLongerBeMarked_nobodyIsAskedToTickAgain", async () => {
    const read = await open(dialog(false));
    fireEvent.click(box());
    await read(dialog(true, null));
    expect([box().checked, why()]).toEqual([false, ""]);
    expect(screen.queryByText(m.requalifyDialog.confirmAgain)).toBeNull();
  });

  it("requalifyDialog_neverTicked_theLeadIsHeldMeanwhile_nothingIsSaid", async () => {
    const read = await open(dialog(false));
    await read(dialog(true));
    expect([box().checked, why()]).toEqual([false, ""]);
  });
});

describe("a survey dialog refused at a field (SV-485)", () => {
  beforeEach(() => tabDrafts.resetFor(null));
  const place = { addressText: "1 Le Loi", wardCode: "W1", latitude: null, longitude: null };
  const field = (label: string) => screen.getByLabelText(new RegExp(`^${label.replace(/[()]/g, "\\$&")}`));

  it("bookDialog_refusedHere_theFocusGoesToTheFirstField_alsoTheSecondTime", async () => {
    await open(<BookDialog kind="RESURVEY" leadPlace={place} onClose={() => undefined} onSaved={() => undefined} />);
    for (let round = 0; round < 2; round += 1) {
      screen.getByRole("button", { name: m.form.save }).focus();
      await press(m.form.save);
      expect(document.activeElement).toBe(field(m.form.start));
    }
  });

  it("bookDialog_refusedByTheServerAtAField_theFocusGoesThere", async () => {
    vi.mocked(bookSurvey).mockResolvedValue({ ok: false, kind: "http", status: 400, code: "VALIDATION_FAILED", fieldErrors: [{ field: "accessNote", message: "x" }] });
    await open(<BookDialog kind="FIRST" leadPlace={place} onClose={() => undefined} onSaved={() => undefined} />);
    const tomorrow = instantToLocalInput(new Date(Date.now() + 86_400_000).toISOString());
    fireEvent.change(field(m.form.start), { target: { value: tomorrow } });
    await press(m.form.save);
    expect(document.activeElement).toBe(field(m.form.accessNote));
  });
});
