import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, SessionSnapshot } from "@/features/auth/client";
import type { LeadDetail, LeadStatus } from "@/features/lead-shared";
import { tabDrafts } from "@/features/lead-shared/client";
import type { SurveyState } from "@/features/surveys/client";
import en from "@/i18n/messages/en.json";

import { viewerOf } from "../lib/viewer";
import type { LeadNoteResult } from "../types";

// Edges only: the signed-in user (the key of the drafts) and the calls of a note and a status change.
const { session } = vi.hoisted(() => ({
  session: {
    status: "signed-in",
    user: {
      userId: "u-sale",
      fullName: "Lan Nguyen",
      username: null,
      roles: ["SALE"],
      phoneVerified: true,
      emailVerified: true,
      requiredAction: null,
    },
  },
}));

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => session as SessionSnapshot,
}));

vi.mock("../services/owner-leads-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/owner-leads-api")>()),
  addNote: vi.fn(),
  changeStatus: vi.fn(),
}));

import { addNote, changeStatus } from "../services/owner-leads-api";

import { HistoryEntryForm } from "./history-entry-form";
import { type LeadDetailController, LeadDetailProvider } from "./lead-detail-context";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const NO_VISIT: SurveyState = { state: "ready", block: { appointments: [] } };

function renderEntry(status: LeadStatus, survey: SurveyState = NO_VISIT) {
  const applyCommandResult = vi.fn();
  const reload = vi.fn(async () => true);
  const controllerOf = (shown: SurveyState, now: LeadStatus): Partial<LeadDetailController> => ({
    userId: "u-sale",
    leadId: "L-1",
    lead: { id: "L-1", status: now },
    version: 4,
    viewer: viewerOf(["SALE"]),
    survey: shown,
    busy: false,
    setBusy: vi.fn(),
    applyCommandResult,
    reload,
    leaveToList: vi.fn(),
  });
  const props = { rowNumber: 2, message: null, onMessage: vi.fn(), onSaved: vi.fn(), onClosedRefused: vi.fn() };
  const ui = (shown: SurveyState, now: LeadStatus = status) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LeadDetailProvider value={controllerOf(shown, now) as LeadDetailController}>
        <table>
          <tbody>
            <HistoryEntryForm {...props} />
          </tbody>
        </table>
      </LeadDetailProvider>
    </NextIntlClientProvider>
  );
  const { rerender } = render(ui(survey));
  /** The survey block arrives, or changes, while the row is open. */
  const showSurvey = (shown: SurveyState) => rerender(ui(shown));
  /** The answer of the command brings the new status, before the reload brings the survey. */
  const showStatus = (now: LeadStatus) => rerender(ui(survey, now));
  return { ...props, applyCommandResult, reload, showSurvey, showStatus };
}

const statusSelect = (): HTMLSelectElement =>
  screen.getByRole("combobox", { name: "Status after this entry" }) as HTMLSelectElement;
const choose = (status: LeadStatus) => fireEvent.change(statusSelect(), { target: { value: status } });
const type = (text: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

beforeEach(() => {
  tabDrafts.resetFor(null);
  vi.mocked(changeStatus)
    .mockReset()
    .mockResolvedValue({ ok: true, status: 200, replayed: false, data: { id: "L-1", version: 5, lastActivityAt: "2026-12-22T02:00:00Z" } });
});

// Pins of the entry row as it was before SV-197: these uses stay as they are.
describe("HistoryEntryForm without a scheduled survey", () => {
  it.each<LeadStatus>(["CONTACTED", "SURVEY_SCHEDULED", "QUALIFIED"])(
    "puts a lead in %s on hold at once, with the text as its note",
    async (status) => {
      const props = renderEntry(status);
      choose("ON_HOLD");
      type(" owner travels ");
      save();

      await vi.waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1));
      expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "ON_HOLD", note: "owner travels", expectedVersion: 4 });
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("asks once more before it closes the lead, then sends the reason", async () => {
    const props = renderEntry("CONTACTED");
    choose("REJECTED");
    type("price too high");
    save();

    const dialog = await screen.findByRole("dialog", { name: "A closed lead cannot be reopened" });
    expect(dialog.textContent).toContain("Close the lead as Declined?");
    expect(dialog.textContent).toContain("price too high");
    expect(changeStatus).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await vi.waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1));
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "REJECTED", reason: "price too high", expectedVersion: 4 });
  });

  it("goes back from the confirmation with the text kept and nothing sent", async () => {
    renderEntry("CONTACTED");
    choose("WITHDRAWN");
    type("sold it");
    save();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("sold it");
    expect(changeStatus).not.toHaveBeenCalled();
  });
});

describe("HistoryEntryForm with a scheduled survey (SV-197)", () => {
  const SCHEDULED: SurveyState = {
    state: "ready",
    block: { appointments: [{ id: "A-1", status: "SCHEDULED", startAt: "2026-12-24T02:00:00Z", surveyorUserId: "u-sale" }] },
  };
  const CANCELS = "This cancels the survey scheduled for 24/12/2026 09:00.";
  const UNKNOWN = "If a survey is still scheduled for this lead, this cancels it.";

  it.each<LeadStatus>(["ON_HOLD", "DUPLICATE", "REJECTED", "WITHDRAWN"])(
    "says under the STATUS select that %s cancels the survey, before anything is saved",
    (target) => {
      renderEntry("SURVEY_SCHEDULED", SCHEDULED);
      expect(screen.queryByText(CANCELS)).toBeNull();
      choose(target);
      expect(screen.getByText(CANCELS)).toBeTruthy();
      expect(document.getElementById(statusSelect().getAttribute("aria-describedby") ?? "")?.textContent).toBe(CANCELS);
      choose("KEEP" as LeadStatus);
      expect(screen.queryByText(CANCELS)).toBeNull();
      expect(statusSelect().hasAttribute("aria-describedby")).toBe(false);
    },
  );

  it("asks once more before On Hold, naming the survey, then sends the note", async () => {
    const props = renderEntry("SURVEY_SCHEDULED", SCHEDULED);
    choose("ON_HOLD");
    type("owner travels");
    save();

    const dialog = await screen.findByRole("dialog", { name: "Put the lead on hold?" });
    expect(within(dialog).getByText(CANCELS)).toBeTruthy();
    expect(dialog.textContent).toContain("owner travels");
    // A held lead is not closed.
    expect(dialog.textContent).not.toMatch(/cannot be reopened|Close the lead/);
    expect(changeStatus).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await vi.waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1));
    expect(changeStatus).toHaveBeenCalledTimes(1);
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "ON_HOLD", note: "owner travels", expectedVersion: 4 });
  });

  it("leaves the lead as it is when the person goes back from On Hold", async () => {
    renderEntry("SURVEY_SCHEDULED", SCHEDULED);
    choose("ON_HOLD");
    save();
    const dialog = await screen.findByRole("dialog", { name: "Put the lead on hold?" });
    // No text was typed: no empty note is shown.
    expect(within(dialog).queryByText("Note")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(statusSelect().value).toBe("ON_HOLD");
    expect(changeStatus).not.toHaveBeenCalled();
  });

  it("names the survey in the confirmation of a close", async () => {
    renderEntry("SURVEY_SCHEDULED", SCHEDULED);
    choose("REJECTED");
    type("price too high");
    save();
    const dialog = await screen.findByRole("dialog", { name: "A closed lead cannot be reopened" });
    expect(within(dialog).getByText(CANCELS)).toBeTruthy();
  });

  it("does not claim a survey while it could not be read, and still asks before On Hold", async () => {
    renderEntry("SURVEY_SCHEDULED", { state: "error", error: { kind: "retry" } });
    choose("ON_HOLD");
    expect(screen.getByText(UNKNOWN)).toBeTruthy();
    save();
    const dialog = await screen.findByRole("dialog", { name: "Put the lead on hold?" });
    expect(within(dialog).getByText(UNKNOWN)).toBeTruthy();
  });

  it("keeps the reason of the question when the survey loads while it is asked", async () => {
    const { showSurvey } = renderEntry("SURVEY_SCHEDULED", { state: "loading" });
    choose("ON_HOLD");
    save();
    const dialog = await screen.findByRole("dialog", { name: "Put the lead on hold?" });

    showSurvey(NO_VISIT);
    expect(within(dialog).getByText(UNKNOWN)).toBeTruthy();
    showSurvey(SCHEDULED);
    expect(within(dialog).getByText(CANCELS)).toBeTruthy();
    expect(within(dialog).queryByText(UNKNOWN)).toBeNull();
  });

  it("keeps the line as it was asked while the saved lead reloads", async () => {
    const { applyCommandResult, reload, showStatus, onSaved } = renderEntry("SURVEY_SCHEDULED", SCHEDULED);
    let finishReload = (loaded: boolean): void => void loaded;
    reload.mockImplementation(() => new Promise<boolean>((resolve) => (finishReload = resolve)));
    applyCommandResult.mockImplementation(() => showStatus("ON_HOLD"));
    choose("ON_HOLD");
    save();
    const dialog = await screen.findByRole("dialog", { name: "Put the lead on hold?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByText(CANCELS)).toBeTruthy();
    expect(within(dialog).queryByText(UNKNOWN)).toBeNull();
    finishReload(true);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it.each<LeadStatus>(["ON_HOLD", "REJECTED"])("still shows %s in STATUS under the question and after a refused save", async (to) => {
    vi.mocked(changeStatus).mockResolvedValue({
      ok: false,
      kind: "http",
      status: 409,
      code: "CONCURRENT_MODIFICATION",
      fieldErrors: [],
    });
    const { onMessage } = renderEntry("SURVEY_SCHEDULED", SCHEDULED);
    const select = statusSelect();
    choose(to);
    type("owner travels");
    save();
    const dialog = await screen.findByRole("dialog");
    expect(select.value).toBe(to);

    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: "stale" })));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(select.value).toBe(to);
  });

  it("says nothing when the lead has no scheduled survey", () => {
    renderEntry("SURVEY_SCHEDULED");
    choose("ON_HOLD");
    expect(document.body.textContent).not.toMatch(/cancels/);
  });
});

describe("HistoryEntryForm, the call-back (acquisition-owner-lead-queue-ui DS-D2 to DS-D5)", () => {
  /** 08:55 in Vietnam; T1 is 09:00 and T2 15:00 of that day. */
  const NOW = "2026-12-24T01:55:00Z";
  const T1 = "2026-12-24T02:00:00Z";
  const T2 = "2026-12-24T08:00:00Z";
  const T1_FIELD = "2026-12-24T09:00";
  const T2_FIELD = "2026-12-24T15:00";
  const T2_SENT = "2026-12-24T08:00:00.000Z";
  const LATER = "2026-12-24T02:05:00Z";
  const HOUR = 3_600_000;
  const T1_ENDS = "The call-back of 24/12/2026 09:00 ends when you save. Choose a new time to call again.";
  const CHOICE = { userId: "u-sale", leadId: "L-1", form: "entryCallBack" } as const;
  const KEY = { ...CHOICE, form: "noteKey" } as const;
  const LOST = { ok: false, kind: "network" } as const;
  const http = (status: number, code: string, field?: string) =>
    ({ ok: false, kind: "http", status, code, fieldErrors: field === undefined ? [] : [{ field, message: "bad" }], correlationId: "c-1" }) as const;
  const saved = (): ApiResult<LeadNoteResult> => ({ ok: true, status: 201, replayed: false, data: {} });
  const VISIT: SurveyState = {
    state: "ready",
    block: { appointments: [{ id: "A-1", status: "SCHEDULED", startAt: "2026-12-26T02:00:00Z", surveyorUserId: "u-sale" }] },
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.mocked(addNote).mockReset().mockImplementation(async () => saved());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** The row over a lead that the page can read again: `next` is what the next reload brings. */
  function openRow(lead: Partial<LeadDetail>, survey: SurveyState = NO_VISIT) {
    const page = { lead: { id: "L-1", status: "CONTACTED", assignedUserId: "u-sale", ...lead } as LeadDetail, next: null as Partial<LeadDetail> | null };
    const props = { rowNumber: 2, message: null, onMessage: vi.fn(), onSaved: vi.fn(), onClosedRefused: vi.fn() };
    const ui = () => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <LeadDetailProvider
          value={
            {
              userId: "u-sale",
              leadId: "L-1",
              lead: page.lead,
              version: 4,
              viewer: viewerOf(["SALE"]),
              survey,
              busy: false,
              setBusy,
              applyNoteResult: vi.fn(),
              applyCommandResult: vi.fn(),
              reload,
              leaveToList: vi.fn(),
            } as Partial<LeadDetailController> as LeadDetailController
          }
        >
          <table>
            <tbody>
              <HistoryEntryForm {...props} />
            </tbody>
          </table>
        </LeadDetailProvider>
      </NextIntlClientProvider>
    );
    const setBusy = vi.fn();
    const reload = vi.fn(async () => {
      if (page.next !== null) show(page.next);
      page.next = null;
      return true;
    });
    let drawn = render(ui());
    const show = (patch: Partial<LeadDetail>) => {
      page.lead = { ...page.lead, ...patch };
      drawn.rerender(ui());
    };
    return {
      ...props,
      reload,
      /** The lead is read again, by the page itself or by the reload after a refusal. */
      reads: (patch: Partial<LeadDetail>) => act(async () => show(patch)),
      nextReloadBrings: (patch: Partial<LeadDetail>) => void (page.next = patch),
      /** The page is left and opened again inside the app. */
      drawAgain: () => {
        drawn.unmount();
        drawn = render(ui());
      },
    };
  }

  const field = () => screen.getByLabelText<HTMLInputElement>("Call back");
  const pick = (value: string) => fireEvent.change(field(), { target: { value } });
  const press = (name: string) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
      // The action, its call and the reload after it are promises only.
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    });
  const passes = (until: string) => act(async () => void vi.advanceTimersByTime(Date.parse(until) - Date.now()));
  const bodies = () => vi.mocked(addNote).mock.calls.map(([, body]) => body);
  const keys = () => vi.mocked(addNote).mock.calls.map(([, , key]) => key);
  const describedBy = () =>
    (field().getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" | ");

  it("note_newCallBack_isSentAsVietnamTime", async () => {
    const row = openRow({});
    expect(field().value).toBe("");
    pick("2026-12-25T10:00");
    expect(describedBy()).toContain("25/12/2026 10:00");
    type("called");
    await press("Save");
    expect(bodies()).toEqual([{ note: "called", nextActionAt: "2026-12-25T03:00:00.000Z" }]);
    expect(row.onSaved).toHaveBeenCalledTimes(1);
  });

  it("onHold_newCallBack_goesThroughTheConfirmation", async () => {
    const row = openRow({ status: "SURVEY_SCHEDULED" }, VISIT);
    choose("ON_HOLD");
    pick(T2_FIELD);
    await press("Save");
    expect(changeStatus).not.toHaveBeenCalled();
    await press("Confirm");
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "ON_HOLD", nextActionAt: T2_SENT, expectedVersion: 4 });
    expect(row.onSaved).toHaveBeenCalledTimes(1);
    expect(tabDrafts.get(CHOICE)).toBeUndefined();
  });

  it("onHold_ownCallBackPassesBehindTheConfirmation_isEnded", async () => {
    openRow({ status: "SURVEY_SCHEDULED", nextActionAt: T1 }, VISIT);
    choose("ON_HOLD");
    type("waiting for the owner");
    await press("Save");
    await passes(LATER);
    expect(describedBy()).toContain(T1_ENDS);
    await press("Confirm");
    expect(vi.mocked(changeStatus).mock.calls).toEqual([
      ["L-1", { toStatus: "ON_HOLD", note: "waiting for the owner", completedNextActionAt: T1, expectedVersion: 4 }],
    ]);
  });

  it("onHold_textGoneBehindTheConfirmation_sendsTheNoteItShows", async () => {
    openRow({ status: "SURVEY_SCHEDULED" }, VISIT);
    choose("ON_HOLD");
    type("waiting for the owner");
    await press("Save");
    // A note sent earlier with the same text answers now and takes the text it sent.
    act(() => tabDrafts.clear({ userId: "u-sale", leadId: "L-1", form: "activity" }));
    expect(screen.getByRole("dialog").textContent).toContain("waiting for the owner");
    await press("Confirm");
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "ON_HOLD", note: "waiting for the owner", expectedVersion: 4 });
  });

  it("onHold_newTimePassesBehindTheConfirmation_isRefused", async () => {
    openRow({ status: "SURVEY_SCHEDULED" }, VISIT);
    choose("ON_HOLD");
    pick(T1_FIELD);
    await press("Save");
    await passes(LATER);
    await press("Confirm");
    expect(changeStatus).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(describedBy()).toContain(en.OwnerLeads.errors.validation.callBackPast);
    expect(document.activeElement).toBe(field());
  });

  it("note_untouched_sendsNoTime", async () => {
    openRow({ nextActionAt: T2 });
    expect(field().value).toBe(T2_FIELD);
    type("called");
    await press("Save");
    expect(bodies()).toEqual([{ note: "called" }]);
  });

  it("note_ownOverdueLead_saysItEnds_andEndsIt", async () => {
    openRow({ nextActionAt: "2026-12-23T02:00:00.123456Z" });
    expect(field().value).toBe("");
    expect(describedBy()).toContain("The call-back of 23/12/2026 09:00 ends when you save. Choose a new time to call again.");
    type("called, no answer");
    await press("Save");
    expect(bodies()).toEqual([{ note: "called, no answer", completedNextActionAt: "2026-12-23T02:00:00.123456Z" }]);
  });

  it("note_leaderOnOverdueLead_keepsIt", async () => {
    openRow({ nextActionAt: "2026-12-23T02:00:00Z", assignedUserId: "u-other" });
    expect(field().value).toBe("2026-12-23T09:00");
    expect(screen.queryByText(/ends when you save/)).toBeNull();
    type("please call today");
    await press("Save");
    expect(bodies()).toEqual([{ note: "please call today" }]);
  });

  it("rowOpen_timePasses_fieldEmpties_lineShows_saveEndsIt", async () => {
    openRow({ nextActionAt: T1 });
    expect(field().value).toBe(T1_FIELD);
    type("called");
    await passes(LATER);
    expect(field().value).toBe("");
    expect(describedBy()).toContain(T1_ENDS);
    await press("Save");
    expect(bodies()).toEqual([{ note: "called", completedNextActionAt: T1 }]);
  });

  it("clock_backInSight_emptiesTheField", async () => {
    openRow({ nextActionAt: T1 });
    // The machine slept: the clock moved on and no timer ran.
    vi.setSystemTime(new Date(LATER));
    expect(field().value).toBe(T1_FIELD);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(field().value).toBe("");
    expect(screen.getByText(T1_ENDS)).toBeTruthy();
  });

  it("clock_farTime_waitsInSteps", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    const waits = () => timers.mock.calls.map(([, ms]) => ms ?? 0).filter((ms) => ms > 60_000);
    openRow({ nextActionAt: "2027-01-23T02:00:00Z" });
    expect(waits()).toEqual([HOUR + 50]);
    await act(async () => void vi.advanceTimersByTime(HOUR + 50));
    expect(waits()).toEqual([HOUR + 50, HOUR + 50]);
    expect(field().value).toBe("2027-01-23T09:00");
    expect(screen.queryByText(/ends when you save/)).toBeNull();
  });

  it("clock_reloadBringsATimeJustPassed_emptiesTheField", async () => {
    const row = openRow({});
    vi.setSystemTime(new Date(LATER));
    await row.reads({ nextActionAt: T1 });
    await act(async () => void vi.advanceTimersByTime(100));
    expect(field().value).toBe("");
    expect(screen.getByText(T1_ENDS)).toBeTruthy();
  });

  it("emptied_notSaved_reloadBringsAnotherTime_showsIt_savesWithoutTime", async () => {
    const row = openRow({ nextActionAt: T1 });
    pick("");
    type("called");
    await row.reads({ nextActionAt: T2 });
    expect(field().value).toBe(T2_FIELD);
    await press("Save");
    expect(bodies()).toEqual([{ note: "called" }]);
  });

  it("callBack_past_isRefused_nothingSent", async () => {
    openRow({});
    pick("2026-12-24T08:54");
    type("called");
    await press("Save");
    expect(describedBy()).toContain("Choose a time that has not passed.");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field());
    // A problem with ACTIVITY goes first; both are said.
    type("");
    await press("Save");
    expect(screen.getByText("Enter the activity.")).toBeTruthy();
    expect(screen.getByText("Choose a time that has not passed.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    choose("ON_HOLD");
    await press("Save");
    expect(screen.getByText("Choose a time that has not passed.")).toBeTruthy();
    expect(addNote).not.toHaveBeenCalled();
    expect(changeStatus).not.toHaveBeenCalled();
  });

  /** What a browser says of half a date; the value stays empty and no change is reported. */
  const typeHalfADate = () => Object.defineProperty(field(), "validity", { configurable: true, value: { badInput: true } });

  it("callBack_halfTyped_isRefused", async () => {
    openRow({ nextActionAt: "2026-12-23T02:00:00Z" });
    typeHalfADate();
    type("called");
    await press("Save");
    expect(describedBy()).toContain("Enter a whole date and time, or clear the field.");
    expect(document.activeElement).toBe(field());
    choose("ON_HOLD");
    await press("Save");
    expect(addNote).not.toHaveBeenCalled();
    expect(changeStatus).not.toHaveBeenCalled();
  });

  it("callBack_halfTypedOverAnEntryThatWentOut_isRefused", async () => {
    openRow({ nextActionAt: "2026-12-23T02:00:00Z" });
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    typeHalfADate();
    await press("Save");
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Enter a whole date and time, or clear the field.")).toBeTruthy();
  });

  it("closingStatus_hidesTheField_sendsNoTime", async () => {
    openRow({ nextActionAt: T1 });
    pick(T2_FIELD);
    choose("REJECTED");
    expect(screen.queryByLabelText("Call back")).toBeNull();
    type("too expensive");
    await press("Save");
    await press("Confirm");
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "REJECTED", reason: "too expensive", expectedVersion: 4 });
    expect(tabDrafts.get(CHOICE)).toBeUndefined();
  });

  it("openStatus_ownOverdueLead_endsTheCallBack", async () => {
    openRow({ nextActionAt: "2026-12-23T02:00:00Z", status: "ASSIGNED" });
    choose("CONTACTED");
    await press("Save");
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "CONTACTED", completedNextActionAt: "2026-12-23T02:00:00Z", expectedVersion: 4 });
  });

  it("callBack_rowDrawnAgain_isKept", () => {
    const row = openRow({ nextActionAt: T1 });
    pick(T2_FIELD);
    row.drawAgain();
    expect(field().value).toBe(T2_FIELD);
    pick("");
    row.drawAgain();
    expect(field().value).toBe("");
  });

  it("callBack_afterTheSave_isForgotten", async () => {
    openRow({});
    pick(T2_FIELD);
    type("called");
    await press("Save");
    expect(tabDrafts.get(CHOICE)).toBeUndefined();
    expect(field().value).toBe("");
  });

  it("answerLost_newTime_leadHasAnother_rowShowsTheSent_sameBodyAndKey", async () => {
    const row = openRow({ nextActionAt: T1 });
    pick(T2_FIELD);
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
    row.nextReloadBrings({ nextActionAt: "2026-12-25T02:00:00Z" });
    await press("Save");
    expect(row.reload).toHaveBeenCalledTimes(1);
    expect(field().value).toBe(T2_FIELD);
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("called");
    expect(describedBy()).toContain("This lead now has a call-back at 25/12/2026 09:00. Saving may replace it.");
    // Also after the page was left, and after the time itself has passed (DS-D4b).
    row.drawAgain();
    vi.setSystemTime(new Date("2026-12-24T09:00:00Z"));
    expect(field().value).toBe(T2_FIELD);
    await press("Save");
    expect(bodies()).toEqual([{ note: "called", nextActionAt: T2_SENT }, { note: "called", nextActionAt: T2_SENT }]);
    expect(keys()[1]).toBe(keys()[0]);
  });

  it("answerLost_endedTime_reloaded_sameBodyAndKey", async () => {
    const ended = "2026-12-23T02:00:00.123456Z";
    const row = openRow({ nextActionAt: ended });
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    // The first sending was saved: the lead has no call-back any more.
    await row.reads({ nextActionAt: undefined });
    row.drawAgain();
    expect(field().value).toBe("");
    await press("Save");
    expect(bodies()).toEqual([{ note: "called", completedNextActionAt: ended }, { note: "called", completedNextActionAt: ended }]);
    expect(keys()[1]).toBe(keys()[0]);
  });

  it("answerLost_textEdited_newKey_callBackStays", async () => {
    const row = openRow({ nextActionAt: T1 });
    pick(T2_FIELD);
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    await row.reads({ nextActionAt: "2026-12-25T02:00:00Z" });
    type("called twice");
    expect(field().value).toBe(T2_FIELD);
    await press("Save");
    expect(bodies()[1]).toEqual({ note: "called twice", nextActionAt: T2_SENT });
    expect(keys()[1]).not.toBe(keys()[0]);
  });

  it("answerLost_plainNoteEdited_overdueMeanwhile_keepsTheCallBack", async () => {
    openRow({ nextActionAt: T1 });
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    await passes(LATER);
    expect(field().value).toBe(T1_FIELD);
    type("called twice");
    expect(field().value).toBe(T1_FIELD);
    await press("Save");
    expect(bodies()).toEqual([{ note: "called" }, { note: "called twice" }]);
  });

  it("answerLost_textGoneMeanwhile_emptyRowSendsNothing", async () => {
    openRow({ nextActionAt: T1 });
    type("called");
    pick(T2_FIELD);
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    // A status change sent earlier with the same text answers now and takes the text it sent.
    act(() => tabDrafts.clear({ userId: "u-sale", leadId: "L-1", form: "activity" }));
    await press("Save");
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(screen.getByText(en.OwnerLeads.errors.validation.activityRequired)).toBeTruthy();
  });

  it("activity_browserKeepsNoTypedText", () => {
    openRow({});
    expect(screen.getByRole("textbox").getAttribute("autocomplete")).toBe("off");
  });

  it("answerLost_callBackEdited_newKey", async () => {
    openRow({ nextActionAt: T1 });
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    pick(T2_FIELD);
    await press("Save");
    expect(bodies()).toEqual([{ note: "called" }, { note: "called", nextActionAt: T2_SENT }]);
    expect(keys()[1]).not.toBe(keys()[0]);
  });

  it("answerLost_otherStatusAndBack_sameKey", async () => {
    openRow({ nextActionAt: T1 });
    pick(T2_FIELD);
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    choose("ON_HOLD");
    choose("KEEP" as LeadStatus);
    await press("Save");
    expect(bodies()[1]).toEqual(bodies()[0]);
    expect(keys()[1]).toBe(keys()[0]);
  });

  it("answerLost_otherStatusSaved_keyGone", async () => {
    openRow({ nextActionAt: T1 });
    pick(T2_FIELD);
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(LOST);
    await press("Save");
    expect(tabDrafts.get(KEY)).toBeDefined();
    choose("ON_HOLD");
    await press("Save");
    expect(changeStatus).toHaveBeenCalledWith("L-1", { toStatus: "ON_HOLD", note: "called", nextActionAt: T2_SENT, expectedVersion: 4 });
    expect(tabDrafts.get(KEY)).toBeUndefined();
    expect(tabDrafts.get(CHOICE)).toBeUndefined();
  });

  it.each(["nextActionAt", "completedNextActionAt"])("refused400_onTheTime_saysSoAtTheField: %s", async (name) => {
    openRow({});
    pick(T2_FIELD);
    type("called");
    vi.mocked(addNote).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", name));
    await press("Save");
    expect(describedBy()).toContain("Enter a whole date and time, or clear the field.");
    expect(screen.getByText("Support code: c-1")).toBeTruthy();
    expect(document.activeElement).toBe(field());

    choose("ON_HOLD");
    expect(screen.queryByText("Support code: c-1")).toBeNull();
    vi.mocked(changeStatus).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", name));
    await press("Save");
    expect(describedBy()).toContain("Enter a whole date and time, or clear the field.");
    expect(screen.getByText("Support code: c-1")).toBeTruthy();
  });
});
