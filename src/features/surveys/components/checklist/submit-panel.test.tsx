import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { checklistDraftKey, writeChecklistDraft } from "../../lib/checklist/checklist-draft";
import { contextOf } from "../../lib/checklist/correction-rule";
import { emptyContent, P1, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { spaceCodes } from "../../lib/checklist/readiness-view";
import { unitKey } from "../../lib/checklist/units";

import { type Autosave, type ChecklistController, ChecklistProvider, type CommandOutcome, NO_AUTOSAVE } from "./checklist-context";
import { pageController } from "./media-fixtures.test-support";
import { SubmitPanel } from "./submit-panel";

const session = vi.hoisted(() => ({ status: "signed-in", cause: undefined as string | undefined }));
vi.mock("@/features/auth/client", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/features/auth/client")>();
  return { ...real, useSession: () => ({ ...session, user: null }) };
});

const VIEW = viewOf(emptyContent("PARTS"), 1, {
  readiness: { submissionAvailable: true, missing: [], unconfirmedTerms: [], warnings: [] },
});
const texts = en.OwnerLeads.checklist.submit;
const REFUSED = "Not saved. We couldn't restore your session. Choose “Try again” above.";

const page = (overrides: Partial<ChecklistController> = {}) =>
  pageController({ view: VIEW, ctx: contextOf(VIEW), locks: NO_LOCKS, spaceCodes: spaceCodes(VIEW), ...overrides });

const inPage = (controller: ChecklistController) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <ChecklistProvider value={controller}>
      <SubmitPanel />
    </ChecklistProvider>
  </NextIntlClientProvider>
);

/** A layout note of G3, typed and not saved. */
function typeNote(controller: ChecklistController) {
  const key = checklistDraftKey({ ...controller, group: "dimensions" });
  tabDrafts.set(key, writeChecklistDraft(1, { [unitKey.spaceField("dimensions", P1, "layoutNote")]: "Two rooms" }, []));
}

const pressSubmit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: texts.button })));

beforeEach(() => {
  Object.assign(session, { status: "signed-in", cause: undefined });
  tabDrafts.resetFor(null);
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(() => tabDrafts.resetFor(null));

describe("SubmitPanel, the warning and the send (survey-checklist submission 6.1)", () => {
  it("submitDialog_unsavedEdit_warns", async () => {
    const controller = page();
    typeNote(controller);
    render(inPage(controller));
    await pressSubmit();
    expect(within(await screen.findByRole("dialog")).queryByText(texts.dialog.unsaved)).not.toBeNull();
  });

  it("submitDialog_nothingUnsaved_noWarning", async () => {
    render(inPage(page()));
    await pressSubmit();
    expect(within(await screen.findByRole("dialog")).queryByText(texts.dialog.unsaved)).toBeNull();
  });

  it("submit_theServerIsBusy_saysHowLongToWait", async () => {
    const error = { kind: "retry", busy: { unit: "seconds", count: 2 } } as const;
    render(inPage(page({ submit: () => Promise.resolve({ kind: "failed", error }) })));
    await pressSubmit();
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: texts.dialog.confirm })));
    expect(screen.getByRole("alert").textContent).toContain("Wait 2 seconds, then try again.");
    expect(screen.queryByText(texts.errors.failed)).toBeNull();
  });

  it("submitConfirm_pressedTwice_sendsOnce", async () => {
    const submit = vi.fn(() => new Promise<CommandOutcome>(() => undefined));
    render(inPage(page({ submit })));
    await pressSubmit();
    const confirm = within(await screen.findByRole("dialog")).getByRole("button", { name: texts.dialog.confirm });
    await act(async () => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

describe("SubmitPanel sends what is typed first (survey-checklist AS-D11)", () => {
  type Ready = Awaited<ReturnType<Autosave["sendReady"]>>;
  /** The page whose sends end when `end` is called; the draft goes with a send that saves it. */
  function openWith(overrides: Partial<ChecklistController> = {}) {
    let end: (ready: Ready) => void = () => undefined;
    const sendReady = vi.fn(() => new Promise<Ready>((resolve) => (end = resolve)));
    const controller = page({ autosave: { ...NO_AUTOSAVE, sendReady }, ...overrides });
    typeNote(controller);
    const { rerender } = render(inPage(controller));
    const again = () => rerender(inPage({ ...controller }));
    return { controller, sendReady, again, end: (ready: Ready) => act(async () => end(ready)) };
  }
  const button = () => screen.getByRole<HTMLButtonElement>("button", { name: texts.button });
  const dialog = () => screen.queryByRole("dialog");
  const saved = () => act(async () => tabDrafts.resetFor(null));

  it("submitPressed_readyEdits_areSentBeforeTheDialog", async () => {
    const { sendReady, end } = openWith();
    await pressSubmit();
    expect(sendReady).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(button().getAttribute("aria-busy")).toBe("true");
    await pressSubmit();
    expect(sendReady).toHaveBeenCalledTimes(1);
    await end({ kind: "sent", view: VIEW });
    expect(dialog()).not.toBeNull();
  });

  it("submitPressed_allSaved_noWarning", async () => {
    const { end } = openWith();
    await pressSubmit();
    await saved();
    await end({ kind: "sent", view: VIEW });
    expect(within(dialog() as HTMLElement).queryByText(texts.dialog.unsaved)).toBeNull();
  });

  it("submitPressed_anEntryLeft_warns", async () => {
    const { end } = openWith();
    await pressSubmit();
    await end({ kind: "sent", view: null });
    expect(within(dialog() as HTMLElement).queryByText(texts.dialog.unsaved)).not.toBeNull();
  });

  it("submitPressed_sessionRefused_namesTheButtonOnly", async () => {
    Object.assign(session, { status: "unavailable", cause: "refused" });
    const { end } = openWith();
    await pressSubmit();
    await end({ kind: "no-answer", reason: "session" });
    expect(dialog()).toBeNull();
    expect(screen.getByText(REFUSED)).toBeTruthy();
  });

  it("submitPressed_unreachableThenRefused_namesTheButtonOnly", async () => {
    Object.assign(session, { status: "unavailable", cause: "unreachable" });
    const { end, again } = openWith();
    await pressSubmit();
    await end({ kind: "no-answer", reason: "session" });
    expect(screen.getByText(/We keep trying/)).toBeTruthy();
    Object.assign(session, { status: "restoring", cause: undefined });
    again();
    expect(screen.getByText(/We keep trying/)).toBeTruthy();
    Object.assign(session, { status: "unavailable", cause: "refused" });
    again();
    expect(screen.queryByText(/We keep trying/)).toBeNull();
    expect(screen.getByText(REFUSED)).toBeTruthy();
  });

  it("submitPressed_sessionBack_theTextGoes", async () => {
    Object.assign(session, { status: "unavailable", cause: "unreachable" });
    const { end, again } = openWith();
    await pressSubmit();
    await end({ kind: "no-answer", reason: "session" });
    Object.assign(session, { status: "signed-in", cause: undefined });
    again();
    expect(screen.queryByText(/Not saved/)).toBeNull();
    expect(dialog()).toBeNull();
  });

  it.each([
    ["network", "Not saved yet. We keep trying while this page is on screen."],
    ["session", "Not saved. We couldn't reach the server to restore your session. We keep trying; you can also choose “Try again” above."],
  ] as const)("submitPressed_noAnswer_noDialog_saysWhy: %s", async (reason, text) => {
    const { end } = openWith();
    await pressSubmit();
    await end({ kind: "no-answer", reason });
    expect(dialog()).toBeNull();
    expect(document.activeElement?.textContent).toBe(text);
    expect(button().getAttribute("aria-busy")).not.toBe("true");
  });

  it("submitPressed_noNetwork_theTextGoes_onceNothingWaitsForAnAnswer (SV-479)", async () => {
    let end: (ready: Ready) => void = () => undefined;
    const sendReady = () => new Promise<Ready>((resolve) => (end = resolve));
    const shows = (state?: "network" | "sending" | "session") =>
      page({ autosave: { ...NO_AUTOSAVE, sendReady, groups: state === undefined ? {} : { dimensions: { state, held: null } } } });
    const { rerender } = render(inPage(shows("network")));
    const text = () => screen.queryByText(/Not saved yet/);
    await pressSubmit();
    await act(async () => end({ kind: "no-answer", reason: "network" }));
    expect(text()).not.toBeNull();
    // Trying again is not an answer yet.
    rerender(inPage(shows("sending")));
    expect(text()).not.toBeNull();
    rerender(inPage(shows("session")));
    expect(text()).not.toBeNull();
    rerender(inPage(shows("network")));
    expect(text()).not.toBeNull();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    rerender(inPage(shows()));
    expect(text()).toBeNull();
    expect(document.activeElement).toBe(button());
    // Nobody pressed anything: the page stays where it was scrolled to (survey-checklist AS-4).
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    focus.mockRestore();
    // The next outage is not about that press.
    rerender(inPage(shows("network")));
    expect(text()).toBeNull();
  });

  it("submitPressed_noNetwork_theLateAnswerClosesTheGate_theFocusStaysInThePanel (SV-479)", async () => {
    let end: (ready: Ready) => void = () => undefined;
    const sendReady = () => new Promise<Ready>((resolve) => (end = resolve));
    const closed = { ...VIEW, readiness: { ...VIEW.readiness, submissionAvailable: false, submissionUnavailableReason: "MISSING_ITEMS" } } as typeof VIEW;
    const shows = (view: typeof VIEW, groups: Autosave["groups"]) => inPage(page({ view, autosave: { ...NO_AUTOSAVE, sendReady, groups } }));
    const { rerender } = render(shows(VIEW, { dimensions: { state: "network", held: null } }));
    await pressSubmit();
    await act(async () => end({ kind: "no-answer", reason: "network" }));
    rerender(shows(closed, { dimensions: { state: "sending", held: null } }));
    rerender(shows(closed, {}));
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
    expect(screen.queryByRole("button", { name: texts.button })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: texts.title }));
  });

  it("submitPressed_noNetwork_theTextGoes_andLeavesTheFieldInUseAlone (SV-479)", async () => {
    let end: (ready: Ready) => void = () => undefined;
    const sendReady = () => new Promise<Ready>((resolve) => (end = resolve));
    const shows = (groups: Autosave["groups"]) => (
      <>
        <input aria-label="Field" />
        {inPage(page({ autosave: { ...NO_AUTOSAVE, sendReady, groups } }))}
      </>
    );
    const { rerender } = render(shows({ dimensions: { state: "network", held: null } }));
    await pressSubmit();
    await act(async () => end({ kind: "no-answer", reason: "network" }));
    screen.getByLabelText("Field").focus();
    rerender(shows({}));
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Field"));
  });

  it("submitPressed_answerClosedTheGate_noDialog", async () => {
    const { end } = openWith();
    await pressSubmit();
    const closed = { ...VIEW, readiness: { ...VIEW.readiness, submissionAvailable: false, submissionUnavailableReason: "MISSING_ITEMS" } } as typeof VIEW;
    await end({ kind: "sent", view: closed });
    expect(dialog()).toBeNull();
    expect(button().getAttribute("aria-busy")).not.toBe("true");
  });

  it("dialogOpen_theSessionIsLostWithATextToSave_theDialogClosesAndSaysWhy", async () => {
    const sendReady = () => Promise.resolve<Ready>({ kind: "sent", view: VIEW });
    const shows = (groups: Autosave["groups"]) => inPage(page({ autosave: { ...NO_AUTOSAVE, sendReady, groups } }));
    const { rerender } = render(shows({}));
    await pressSubmit();
    expect(dialog()).not.toBeNull();
    rerender(shows({ dimensions: { state: "session", held: null } }));
    expect(dialog()).toBeNull();
    expect(screen.queryByText(/^Not saved\. We couldn't/)).not.toBeNull();
  });

  it("submitConfirmed_noNetwork_isGivenUp_andNotSentLater", async () => {
    const submit = vi.fn(() => Promise.resolve<CommandOutcome>({ kind: "failed", error: { kind: "retry" } }));
    const { end } = openWith({ submit });
    await pressSubmit();
    await saved();
    await end({ kind: "sent", view: VIEW });
    await act(async () => void fireEvent.click(within(dialog() as HTMLElement).getByRole("button", { name: texts.dialog.confirm })));
    expect(dialog()).toBeNull();
    expect(document.activeElement?.textContent).not.toBe("");
    await act(async () => void window.dispatchEvent(new Event("online")));
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
