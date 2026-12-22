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

describe.each(["as it is", "after act"] as const)("AssignDialog measured %s", (kind) => {
  it.each(Array.from({ length: 300 }, (_, n) => n))("same person %i", async () => {
    vi.mocked(listAssignees).mockReset().mockResolvedValue(loaded(STAFF));
    const props = renderDialog({ id: "L-1", assignedUserId: "u-lan", assignedUserName: "Lan Nguyen" });
    await screen.findByRole("option", { name: "Lan Nguyen · Sale" });
    expect(assigneeSelect().value).toBe("u-lan");
    if (kind === "after act") await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));
    await new Promise((resolve) => setTimeout(resolve, 60));
    const asked = screen.queryByText("Choose a staff member.") !== null;
    expect(`done ${props.onDone.mock.calls.length}, asked for a person ${asked}`).toBe("done 1, asked for a person false");
  });
});
