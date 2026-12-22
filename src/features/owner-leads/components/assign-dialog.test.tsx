import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, SessionSnapshot } from "@/features/auth/client";
import type { EligibleAssignee, LeadDetail } from "@/features/lead-shared";
import type { SurveyState } from "@/features/surveys/client";
import en from "@/i18n/messages/en.json";

import { viewerOf } from "../lib/viewer";

// Edges only: the signed-in user (the key of the note draft), the assignee list call and the assign call.
const { session } = vi.hoisted(() => ({
  session: {
    status: "signed-in",
    user: {
      userId: "u-leader",
      fullName: "Minh Tran",
      username: null,
      roles: ["SALE_LEADER"],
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
  listAssignees: vi.fn(),
  assignLead: vi.fn(),
}));

import { assignLead, listAssignees } from "../services/owner-leads-api";

import { AssignDialog } from "./assign-dialog";
import { type LeadDetailController, LeadDetailProvider } from "./lead-detail-context";

// jsdom 30 has the dialog element but not its methods. The Dialog component needs two, as a browser has them:
// showModal opens the dialog, close closes it and fires "close".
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

const STAFF: EligibleAssignee[] = [
  { userId: "u-lan", fullName: "Lan Nguyen", roles: ["SALE"] },
  { userId: "u-minh", fullName: "Minh Tran", roles: ["SALE", "SALE_LEADER"] },
];

const loaded = (list: EligibleAssignee[]): ApiResult<EligibleAssignee[]> => ({ ok: true, status: 200, replayed: false, data: list });

const NO_VISIT: SurveyState = { state: "ready", block: { appointments: [] } };

/** What the detail page gives the dialog; the dialog reads the lead and its version, and calls back after a save. */
function controllerFor(lead: LeadDetail, survey: SurveyState): LeadDetailController {
  const controller: Partial<LeadDetailController> = {
    userId: "u-leader",
    leadId: "L-1",
    lead,
    version: 4,
    viewer: viewerOf(["SALE_LEADER"]),
    survey,
    applyCommandResult: vi.fn(),
    reload: vi.fn(async () => true),
    leaveToList: vi.fn(),
  };
  return controller as LeadDetailController;
}

function renderDialog(lead: LeadDetail, survey: SurveyState = NO_VISIT) {
  const props = { message: null, onMessage: vi.fn(), onDone: vi.fn(), onClose: vi.fn(), onBusy: vi.fn() };
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LeadDetailProvider value={controllerFor(lead, survey)}>
        <AssignDialog {...props} />
      </LeadDetailProvider>
    </NextIntlClientProvider>,
  );
  return props;
}

/** The footer of the dialog: the row that holds its submit button. */
function footer(): HTMLElement {
  const row = screen.getByRole("button", { name: "Assign" }).parentElement;
  if (row === null) throw new Error("the Assign button has no parent");
  return row;
}

const assigneeSelect = (): HTMLSelectElement => screen.getByRole("combobox", { name: /Assign to/ }) as HTMLSelectElement;

describe("AssignDialog", () => {
  beforeEach(() => {
    vi.mocked(listAssignees).mockReset();
    vi.mocked(assignLead).mockReset();
  });

  it("loads the staff who can take the lead and lists them by name and role", async () => {
    let answer: (result: ApiResult<EligibleAssignee[]>) => void = () => undefined;
    vi.mocked(listAssignees).mockReturnValue(new Promise((resolve) => (answer = resolve)));

    renderDialog({ id: "L-1", assignedUserId: undefined });

    expect(screen.getByRole("dialog", { name: "Assign lead" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Loading staff…");

    answer(loaded(STAFF));

    expect(await screen.findByRole("option", { name: "Lan Nguyen · Sale" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Minh Tran · Sale leader" })).toBeTruthy();
    expect(assigneeSelect().value).toBe("");
  });

  it("asks for a staff member when Assign is pressed with nobody chosen, and sends nothing", async () => {
    vi.mocked(listAssignees).mockResolvedValue(loaded(STAFF));
    renderDialog({ id: "L-1", assignedUserId: undefined });
    await screen.findByRole("option", { name: "Lan Nguyen · Sale" });

    fireEvent.click(screen.getByRole("button", { name: "Assign" }));

    expect(await screen.findByText("Choose a staff member.")).toBeTruthy();
    expect(assignLead).not.toHaveBeenCalled();
  });

  it("opens a reassignment on the current assignee, and pressing Assign for the same person sends nothing", async () => {
    vi.mocked(listAssignees).mockResolvedValue(loaded(STAFF));
    const props = renderDialog({ id: "L-1", assignedUserId: "u-lan", assignedUserName: "Lan Nguyen" });

    expect(screen.getByRole("dialog", { name: "Reassign lead" })).toBeTruthy();
    await screen.findByRole("option", { name: "Lan Nguyen · Sale" });
    expect(assigneeSelect().value).toBe("u-lan");
    // React gives the form its newest action in an effect after the paint. A click before that runs the one that knew no
    // list yet and asks for a person: one run in a few hundred was red for it (SV-404).
    await act(async () => undefined);

    fireEvent.click(screen.getByRole("button", { name: "Assign" }));

    await vi.waitFor(() => expect(props.onDone).toHaveBeenCalledWith(null));
    expect(assignLead).not.toHaveBeenCalled();
  });

  it("sends the assignment to another person with the note and the version, then closes", async () => {
    vi.mocked(listAssignees).mockResolvedValue(loaded(STAFF));
    vi.mocked(assignLead).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { id: "L-1", version: 5, lastActivityAt: "2026-12-22T02:00:00Z" } });
    const props = renderDialog({ id: "L-1", status: "CONTACTED", assignedUserId: "u-lan", assignedUserName: "Lan Nguyen" });
    await screen.findByRole("option", { name: "Minh Tran · Sale leader" });

    fireEvent.change(assigneeSelect(), { target: { value: "u-minh" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "Lan is away" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));

    await vi.waitFor(() => expect(props.onDone).toHaveBeenCalledWith({ kind: "assigned" }));
    expect(assignLead).toHaveBeenCalledWith("L-1", { assigneeUserId: "u-minh", note: "Lan is away", expectedVersion: 4 });
  });

  it("shows a failed staff list with its support code, and Try again loads it again", async () => {
    vi.mocked(listAssignees)
      .mockResolvedValueOnce({ ok: false, kind: "http", status: 500, fieldErrors: [], correlationId: "c0ffee12" })
      .mockResolvedValueOnce(loaded(STAFF));
    renderDialog({ id: "L-1", assignedUserId: undefined });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not load the staff list.");
    expect(alert.textContent).toContain("Support code: c0ffee12");
    expect((screen.getByRole("button", { name: "Assign" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("option", { name: "Lan Nguyen · Sale" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes on Cancel", async () => {
    vi.mocked(listAssignees).mockResolvedValue(loaded(STAFF));
    const props = renderDialog({ id: "L-1", assignedUserId: undefined });
    await screen.findByRole("option", { name: "Lan Nguyen · Sale" });

    // The footer button, found by where it is; the close button in the corner carries the same name and effect.
    expect(screen.getAllByRole("button", { name: "Cancel" })).toHaveLength(2);
    fireEvent.click(within(footer()).getByRole("button", { name: "Cancel" }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe("AssignDialog for a lead with a scheduled survey (SV-197)", () => {
  const LEAD: LeadDetail = { id: "L-1", status: "SURVEY_SCHEDULED", assignedUserId: "u-lan", assignedUserName: "Lan Nguyen" };
  const scheduled = (state: "CONFIRMED" | "UNCONFIRMED"): SurveyState => ({
    state: "ready",
    block: {
      appointments: [
        { id: "A-1", status: "SCHEDULED", startAt: "2026-12-24T02:00:00Z", surveyorUserId: "u-lan", confirmation: { state } },
      ],
    },
  });
  const pick = (userId: string) => fireEvent.change(assigneeSelect(), { target: { value: userId } });

  beforeEach(() => {
    vi.mocked(listAssignees).mockReset().mockResolvedValue(loaded(STAFF));
    vi.mocked(assignLead).mockReset();
  });

  it("says the survey moves, once another person is picked", async () => {
    renderDialog(LEAD, scheduled("UNCONFIRMED"));
    await screen.findByRole("option", { name: "Minh Tran · Sale leader" });
    expect(screen.queryByText(/survey/i)).toBeNull();

    pick("u-minh");
    const line = "The survey scheduled for 24/12/2026 09:00 moves to Minh Tran.";
    expect(screen.getByText(line)).toBeTruthy();
    // Tied to the select, so a screen reader hears it with the choice.
    expect(document.getElementById(assigneeSelect().getAttribute("aria-describedby") ?? "")?.textContent).toBe(line);
    expect(assignLead).not.toHaveBeenCalled();

    pick("u-lan");
    expect(screen.queryByText(/survey/i)).toBeNull();
    expect(assigneeSelect().hasAttribute("aria-describedby")).toBe(false);
  });

  it("says the owner's confirmation is removed when there is one", async () => {
    renderDialog(LEAD, scheduled("CONFIRMED"));
    await screen.findByRole("option", { name: "Minh Tran · Sale leader" });
    pick("u-minh");
    expect(
      screen.getByText("The survey scheduled for 24/12/2026 09:00 moves to Minh Tran, and the owner's confirmation is removed."),
    ).toBeTruthy();
  });

  it("still shows the person who was picked, and the next Assign sends that person, after a refused save", async () => {
    vi.mocked(assignLead).mockResolvedValue({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    const { onMessage } = renderDialog(LEAD, scheduled("UNCONFIRMED"));
    await screen.findByRole("option", { name: "Minh Tran · Sale leader" });
    pick("u-minh");
    const assign = within(footer()).getByRole("button", { name: "Assign" });
    fireEvent.click(assign);
    await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: "stale" })));
    await vi.waitFor(() => expect((assign as HTMLButtonElement).disabled).toBe(false));

    expect(assigneeSelect().value).toBe("u-minh");
    fireEvent.click(assign);
    await vi.waitFor(() => expect(assignLead).toHaveBeenCalledTimes(2));
    expect(vi.mocked(assignLead).mock.lastCall?.[1].assigneeUserId).toBe("u-minh");
  });

  it("does not claim a survey while it is loading", async () => {
    renderDialog(LEAD, { state: "loading" });
    await screen.findByRole("option", { name: "Minh Tran · Sale leader" });
    pick("u-minh");
    expect(
      screen.getByText("If a survey is still scheduled for this lead, it moves to Minh Tran and any owner confirmation is removed."),
    ).toBeTruthy();
  });

  it("says nothing when no survey is scheduled", async () => {
    renderDialog(LEAD);
    await screen.findByRole("option", { name: "Minh Tran · Sale leader" });
    pick("u-minh");
    expect(screen.queryByText(/survey/i)).toBeNull();
  });
});
