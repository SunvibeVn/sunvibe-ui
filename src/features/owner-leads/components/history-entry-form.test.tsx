import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSnapshot } from "@/features/auth/client";
import type { LeadStatus } from "@/features/lead-shared";
import { tabDrafts } from "@/features/lead-shared/client";
import type { SurveyState } from "@/features/surveys/client";
import en from "@/i18n/messages/en.json";

import { viewerOf } from "../lib/viewer";

// Edges only: the signed-in user (the key of the drafts) and the status change call.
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
  changeStatus: vi.fn(),
}));

import { changeStatus } from "../services/owner-leads-api";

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
