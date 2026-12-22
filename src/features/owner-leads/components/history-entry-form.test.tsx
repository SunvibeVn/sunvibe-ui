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
  const controller: Partial<LeadDetailController> = {
    userId: "u-sale",
    leadId: "L-1",
    lead: { id: "L-1", status },
    version: 4,
    viewer: viewerOf(["SALE"]),
    survey,
    busy: false,
    setBusy: vi.fn(),
    applyCommandResult: vi.fn(),
    reload: vi.fn(async () => true),
    leaveToList: vi.fn(),
  };
  const props = { rowNumber: 2, message: null, onMessage: vi.fn(), onSaved: vi.fn(), onClosedRefused: vi.fn() };
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LeadDetailProvider value={controller as LeadDetailController}>
        <table>
          <tbody>
            <HistoryEntryForm {...props} />
          </tbody>
        </table>
      </LeadDetailProvider>
    </NextIntlClientProvider>,
  );
  return props;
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
    .mockResolvedValue({ ok: true, status: 200, replayed: false, data: { id: "L-1", version: 5 } });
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
