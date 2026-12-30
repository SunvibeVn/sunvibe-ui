import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, SessionSnapshot } from "@/features/auth/client";
import type { EligibleAssignee, LeadSummary } from "@/features/lead-shared";
import { listFlash, tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { parseListState, serializeListState } from "../lib/list-url-state";
import { viewerOf } from "../lib/viewer";
import type { AssignLeadsResult, LeadPage } from "../types";

// Edges only: the URL (already normalized for the viewer), the signed-in user and the API calls of the list page.
const { navigation, session } = vi.hoisted(() => ({
  navigation: { query: "", router: { replace: () => undefined } },
  session: {
    status: "signed-in",
    user: {
      userId: "u-leader",
      fullName: "Minh Tran",
      username: null,
      roles: ["SALE_LEADER"] as string[],
      phoneVerified: true,
      emailVerified: true,
      requiredAction: null,
    },
  },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace/owner-leads",
  useSearchParams: () => new URLSearchParams(navigation.query),
  useRouter: () => navigation.router,
}));

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => session as SessionSnapshot,
}));

vi.mock("../services/owner-leads-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/owner-leads-api")>()),
  listLeads: vi.fn(),
  listWards: vi.fn(),
  listAssignees: vi.fn(),
  assignLeads: vi.fn(),
  getLead: vi.fn(),
  getLeadSurvey: vi.fn(),
}));

import { assignLeads, getLead, getLeadSurvey, listAssignees, listLeads, listWards } from "../services/owner-leads-api";

import { LeadListView } from "./lead-list-view";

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

const lead = (id: string, status: LeadSummary["status"], version: number, holder: string | null): LeadSummary => ({
  id,
  requestCode: `SV-E2EA-${id}`,
  status,
  version,
  assignedUserId: holder,
  lastActivityAt: "2026-11-01T02:00:00Z",
  createdAt: "2026-11-01T02:00:00Z",
});

const ROWS = [lead("L007", "ASSIGNED", 1, "u-sale"), lead("L009", "ASSIGNED", 2, "u-sale"), lead("L011", "REJECTED", 3, "u-sale")];

/** One answer of the list call; each call gives a new object, as the network does. */
const listAnswer = (): ApiResult<LeadPage> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { items: ROWS.map((row) => ({ ...row })), page: 0, size: 20, totalElements: ROWS.length },
});

const STAFF: EligibleAssignee[] = [{ userId: "u-lan", fullName: "Lan Nguyen", roles: ["SALE"] }];

function showAs(roles: string[], query: string) {
  session.user.roles = roles;
  navigation.query = serializeListState(parseListState(new URLSearchParams(query), viewerOf(roles)));
}

const list = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <LeadListView />
  </NextIntlClientProvider>
);
const renderList = () => render(list());

/** The table and the cards both render in jsdom: the first box of a code is the table's. */
const boxOf = (code: string): HTMLInputElement =>
  screen.getAllByRole("checkbox", { name: `Select ${code}` })[0] as HTMLInputElement;

async function selectAndOpen() {
  await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
  fireEvent.click(boxOf("SV-E2EA-L007"));
  fireEvent.click(boxOf("SV-E2EA-L009"));
  expect(screen.getByText("2 leads selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Assign selected" }));
  const dialog = await screen.findByRole("dialog", { name: "Assign 2 leads" });
  await within(dialog).findByRole("option", { name: "Lan Nguyen · Sale" });
  fireEvent.change(within(dialog).getByRole("combobox", { name: /Assign to/ }), { target: { value: "u-lan" } });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Note" }), { target: { value: "Chuyển lead" } });
  return dialog;
}

describe("LeadListView bulk assignment (acquisition-owner-lead-bulk-assign spec 6.2)", () => {
  beforeEach(() => {
    vi.mocked(listLeads).mockReset().mockImplementation(async () => listAnswer());
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
    vi.mocked(assignLeads).mockReset();
    tabDrafts.resetFor(null);
  });

  it("selects open rows of All Leads, assigns them, shows the result and reads the list once more with nothing selected", async () => {
    showAs(["SALE_LEADER"], "scope=all&status=ASSIGNED&status=REJECTED");
    const result: AssignLeadsResult = {
      results: [
        { leadId: "L007", outcome: "ASSIGNED" },
        { leadId: "L009", outcome: "STALE" },
      ],
    };
    vi.mocked(assignLeads).mockResolvedValue({ ok: true, status: 200, replayed: false, data: result });
    renderList();

    const dialog = await selectAndOpen();
    expect(screen.queryAllByRole("checkbox", { name: "Select SV-E2EA-L011" })).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Assign" }));

    const region = await screen.findByRole("region", { name: "Assignment result" });
    expect(within(region).getByText("1 assigned · 0 unchanged · 1 not assigned")).toBeTruthy();
    expect(within(region).getAllByRole("listitem").map((line) => line.textContent)).toEqual([
      "SV-E2EA-L007 Assigned",
      "SV-E2EA-L009 Not assigned: someone else just updated this lead",
    ]);
    expect(assignLeads).toHaveBeenCalledWith({
      assigneeUserId: "u-lan",
      note: "Chuyển lead",
      leads: [
        { leadId: "L007", expectedVersion: 1 },
        { leadId: "L009", expectedVersion: 2 },
      ],
    });

    // The list is read again; the new answer has nothing selected and the panel is free again.
    await vi.waitFor(() => expect(listLeads).toHaveBeenCalledTimes(2));
    await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
    expect(boxOf("SV-E2EA-L007").checked).toBe(false);
    expect(boxOf("SV-E2EA-L007").disabled).toBe(false);
    expect(screen.queryByText(/leads? selected$/)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Assignment result" })).toBeTruthy();
    // Selecting and assigning read no detail and no survey (AC-17).
    expect(getLead).not.toHaveBeenCalled();
    expect(getLeadSurvey).not.toHaveBeenCalled();

    fireEvent.click(within(region).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("region", { name: "Assignment result" })).toBeNull();
  });

  it("shows the unknown-result notice when the answer is lost, reads the list again and keeps the note", async () => {
    showAs(["SALE_LEADER"], "scope=all&status=ASSIGNED");
    vi.mocked(assignLeads).mockResolvedValue({ ok: false, kind: "http", status: 503, fieldErrors: [], correlationId: "c0ffee12" });
    renderList();

    const dialog = await selectAndOpen();
    fireEvent.click(within(dialog).getByRole("button", { name: "Assign" }));

    expect(await screen.findByText(/We could not tell whether the leads were assigned\./)).toBeTruthy();
    expect(screen.getByText("Support code: c0ffee12")).toBeTruthy();
    await vi.waitFor(() => expect(listLeads).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog")).toBeNull();

    // The dialog opened again holds the typed note.
    await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
    fireEvent.click(boxOf("SV-E2EA-L007"));
    fireEvent.click(screen.getByRole("button", { name: "Assign selected" }));
    const again = await screen.findByRole("dialog", { name: "Assign 1 lead" });
    expect((within(again).getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement).value).toBe("Chuyển lead");
    // A new action drops the notice.
    expect(screen.queryByText(/We could not tell/)).toBeNull();
  });

  it("selects every open row of the page with select-all and clears them", async () => {
    showAs(["SALE_LEADER"], "scope=all&status=ASSIGNED&status=REJECTED");
    renderList();

    const selectAll = (await screen.findByRole("checkbox", { name: "Select all open leads on this page" })) as HTMLInputElement;
    fireEvent.click(selectAll);
    expect(screen.getByText("2 leads selected")).toBeTruthy();
    expect(boxOf("SV-E2EA-L009").checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText(/leads? selected$/)).toBeNull();
    expect(boxOf("SV-E2EA-L009").checked).toBe(false);
  });

  it("says once what became of a withdrawal, after its lead is gone", async () => {
    for (const [kind, words] of [
      ["withdrawalNotStored", "The landlord's withdrawal was not stored. You can no longer see this lead."],
      ["withdrawalStored", "The landlord's withdrawal is recorded. You can no longer see this lead."],
      ["withdrawalUnsure", "It is not certain that the landlord's withdrawal was stored, and you can no longer see this lead. Tell a manager."],
    ] as const) {
      showAs(["SALE"], "scope=mine");
      listFlash.set("u-leader", kind);
      const { unmount } = renderList();
      expect(await screen.findByText(words)).toBeTruthy();
      expect(listFlash.take("u-leader")).toBeNull();
      unmount();
    }
  });

  it("shows no box and no panel on My Leads", async () => {
    showAs(["SALE"], "scope=mine");
    renderList();

    await screen.findAllByRole("link", { name: "View SV-E2EA-L007" });
    expect(screen.queryByRole("checkbox", { name: /^Select / })).toBeNull();
    expect(screen.queryByRole("button", { name: "Assign selected" })).toBeNull();
  });
});

describe("LeadListView with no lead to show", () => {
  beforeEach(() => {
    vi.mocked(listLeads)
      .mockReset()
      .mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [], page: 0, size: 20, totalElements: 0 } });
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
  });

  it.each([
    ["scope=mine", "You have no leads yet. New leads assigned to you will show here."],
    ["scope=all", "There are no unassigned leads."],
    ["scope=mine&status=ON_HOLD", "No leads match the filters."],
    ["scope=mine&code=SV-AB2C-DE3F", "No lead in My Leads has the code SV-AB2C-DE3F."],
    ["scope=all&code=SV-AB2C-DE3F", "No lead has the code SV-AB2C-DE3F."],
    ["scope=all&code=SV-AB2C-DE3F&status=REJECTED", "No leads match the filters."],
  ])("says why the list is empty: %s", async (query, text) => {
    showAs(["SALE_LEADER"], query);
    renderList();
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe("LeadListView when its tab is shown again (SV-200)", () => {
  /** The browser says the tab is on screen again. */
  const comeBack = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  const NEW = lead("L020", "ASSIGNED", 1, "u-sale");
  const withNew = (): ApiResult<LeadPage> => ({
    ok: true,
    status: 200,
    replayed: false,
    data: { items: [NEW, ...ROWS], page: 0, size: 20, totalElements: 4 },
  });

  beforeEach(() => {
    vi.mocked(listLeads).mockReset().mockImplementation(async () => listAnswer());
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
    session.status = "signed-in";
  });
  afterEach(() => {
    vi.restoreAllMocks();
    session.status = "signed-in";
  });

  async function openList(query = "scope=all&status=ASSIGNED&status=REJECTED") {
    showAs(["SALE_LEADER"], query);
    const view = renderList();
    await screen.findAllByRole("link", { name: "View SV-E2EA-L007" });
    return view;
  }

  it("reads once behind the rows and shows the new lead; a half-typed code stays", async () => {
    await openList();
    const code = screen.getByRole<HTMLInputElement>("textbox", { name: "Request code" });
    fireEvent.change(code, { target: { value: "SV-AB2" } });
    let land: (answer: ApiResult<LeadPage>) => void = () => undefined;
    vi.mocked(listLeads).mockReturnValueOnce(new Promise((resolve) => (land = resolve)));

    await comeBack();
    expect(listLeads).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole("link", { name: "View SV-E2EA-L007" }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Loading leads…")).toBeNull();

    await act(async () => land(withNew()));
    expect(screen.getAllByRole("link", { name: "View SV-E2EA-L020" }).length).toBeGreaterThan(0);
    expect(code.value).toBe("SV-AB2");
    expect(screen.getByRole("textbox", { name: "Request code" })).toBe(code);
  });

  it("reads nothing while leads are selected or their dialog is open: the work stays", async () => {
    await openList();
    fireEvent.click(boxOf("SV-E2EA-L007"));
    await comeBack();
    expect(listLeads).toHaveBeenCalledTimes(1);
    expect(boxOf("SV-E2EA-L007").checked).toBe(true);

    fireEvent.click(boxOf("SV-E2EA-L007"));
    const dialog = await selectAndOpen();
    await comeBack();
    expect(listLeads).toHaveBeenCalledTimes(1);
    expect((within(dialog).getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement).value).toBe("Chuyển lead");
  });

  it("an answer that arrives after the user started to select does not take the selection", async () => {
    await openList();
    let land: (answer: ApiResult<LeadPage>) => void = () => undefined;
    vi.mocked(listLeads).mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    await comeBack();
    fireEvent.click(boxOf("SV-E2EA-L007"));
    await act(async () => land(withNew()));
    expect(boxOf("SV-E2EA-L007").checked).toBe(true);
    expect(screen.getByText("1 lead selected")).toBeTruthy();
  });

  it("a 403 lands also after the user started to select", async () => {
    await openList();
    let land: (answer: ApiResult<LeadPage>) => void = () => undefined;
    vi.mocked(listLeads).mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    await comeBack();
    fireEvent.click(boxOf("SV-E2EA-L007"));
    await act(async () => land({ ok: false, kind: "http", status: 403, code: "ACCESS_DENIED", fieldErrors: [] }));
    expect(screen.queryAllByRole("link", { name: "View SV-E2EA-L007" })).toEqual([]);
  });

  it.each([
    ["no answer", { ok: false, kind: "network" }],
    ["a session that cannot be restored for now", { ok: false, kind: "unavailable" }],
    ["a server error", { ok: false, kind: "http", status: 503, fieldErrors: [] }],
  ] as const)("%s keeps the rows", async (_name, failure) => {
    await openList();
    vi.mocked(listLeads).mockResolvedValue(failure as ApiResult<LeadPage>);
    await comeBack();
    expect(listLeads).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole("link", { name: "View SV-E2EA-L007" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // acquisition-owner-lead-queue-ui DS-13: judged with the time the rows were read, so a mark and its place agree.
  it("list_rowsKeptAfterAFailedRead_keepTheirMark", async () => {
    const readAt = Date.parse("2026-11-05T01:59:00Z");
    const now = vi.spyOn(Date, "now").mockReturnValue(readAt);
    const dueSoon = (): ApiResult<LeadPage> => ({
      ok: true,
      status: 200,
      replayed: false,
      data: { items: [{ ...ROWS[0], nextActionAt: "2026-11-05T02:00:00Z" }], page: 0, size: 20, totalElements: 1 },
    });
    vi.mocked(listLeads).mockImplementation(async () => dueSoon());
    await openList();
    expect(screen.getAllByText("Call back 05/11/2026 09:00").length).toBeGreaterThan(0);

    now.mockReturnValue(readAt + 120_000);
    vi.mocked(listLeads).mockResolvedValueOnce({ ok: false, kind: "network" });
    await comeBack();
    expect(listLeads).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("Call back 05/11/2026 09:00").length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/^Overdue call-back/)).toEqual([]);

    await comeBack();
    expect(screen.getAllByText("Overdue call-back 05/11/2026 09:00").length).toBeGreaterThan(0);
  });

  it("a 403 takes the rows away", async () => {
    await openList();
    vi.mocked(listLeads).mockResolvedValue({ ok: false, kind: "http", status: 403, code: "ACCESS_DENIED", fieldErrors: [] });
    await comeBack();
    expect(screen.queryAllByRole("link", { name: "View SV-E2EA-L007" })).toEqual([]);
  });

  it("reads nothing when the tab goes, or while the session cannot be restored (auth-browser-session S-17)", async () => {
    const view = await openList();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await comeBack();
    expect(listLeads).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    vi.mocked(listLeads).mockImplementation(async () => listAnswer());

    session.status = "unavailable";
    view.rerender(list());
    const calls = vi.mocked(listLeads).mock.calls.length;
    await comeBack();
    expect(vi.mocked(listLeads).mock.calls.length).toBe(calls);

    // The session is back: the list catches up by itself.
    session.status = "signed-in";
    await act(async () => view.rerender(list()));
    expect(vi.mocked(listLeads).mock.calls.length).toBe(calls + 1);
  });
});

describe("LeadListView with a request code (SV-198)", () => {
  const CODE = "SV-AB2C-DE3F";

  beforeEach(() => {
    vi.mocked(listLeads).mockReset().mockImplementation(async () => listAnswer());
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
  });

  it("asks the API for the code in every status of the tab, once", async () => {
    showAs(["SALE"], `scope=mine&code=${CODE}`);
    renderList();
    await screen.findAllByRole("link", { name: "View SV-E2EA-L007" });
    expect(vi.mocked(listLeads).mock.calls.map(([query]) => query)).toEqual([
      {
        scope: "mine",
        status: ["ASSIGNED", "CONTACTED", "SURVEY_SCHEDULED", "QUALIFIED", "ON_HOLD", "DUPLICATE", "REJECTED", "WITHDRAWN"],
        requestCode: CODE,
        page: 0,
        size: 20,
      },
    ]);
  });

  it("offers a leader the same search in All Leads when My Leads has no such lead, and a SALE no other tab", async () => {
    vi.mocked(listLeads).mockResolvedValue({
      ok: true,
      status: 200,
      replayed: false,
      data: { items: [], page: 0, size: 20, totalElements: 0 },
    });
    showAs(["SALE_LEADER"], `scope=mine&code=${CODE}`);
    const view = renderList();
    const link = await screen.findByRole("link", { name: "Look in All Leads" });
    expect(link.getAttribute("href")).toBe(`/workspace/owner-leads?scope=all&code=${CODE}`);
    view.unmount();

    showAs(["SALE"], `scope=mine&code=${CODE}`);
    renderList();
    await screen.findByText(`No lead in My Leads has the code ${CODE}.`);
    expect(screen.queryByRole("link", { name: "Look in All Leads" })).toBeNull();
  });
});

describe("LeadListView, a bulk assignment whose dialog was closed while it ran (SV-297 a)", () => {
  beforeEach(() => {
    vi.mocked(listLeads).mockReset().mockImplementation(async () => listAnswer());
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
    vi.mocked(assignLeads).mockReset();
    tabDrafts.resetFor(null);
  });

  const refusal = (status: number, field?: string): ApiResult<AssignLeadsResult> => ({
    ok: false,
    kind: "http",
    status,
    fieldErrors: field === undefined ? [] : [{ field, message: "server text" }],
    correlationId: "c0ffee12",
  });

  /** Assigns two leads, closes the dialog with Esc when `closed`, and then the server answers. */
  async function assignAndAnswer(answer: ApiResult<AssignLeadsResult>, closed: boolean) {
    showAs(["SALE_LEADER"], "scope=all&status=ASSIGNED");
    let land: (result: ApiResult<AssignLeadsResult>) => void = () => undefined;
    vi.mocked(assignLeads).mockReturnValue(new Promise((resolve) => (land = resolve)));
    renderList();
    const dialog = await selectAndOpen();
    fireEvent.click(within(dialog).getByRole("button", { name: "Assign" }));
    await vi.waitFor(() => expect(assignLeads).toHaveBeenCalledTimes(1));
    if (closed) {
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    await act(async () => land(answer));
  }

  it.each([
    ["400 on the note", refusal(400, "note"), "The note is not valid."],
    ["400 on the person", refusal(400, "assigneeUserId"), "The selected staff member is not valid."],
    ["400 on the leads", refusal(400, "leads[0].leadId"), "Some details are not valid. Please check them."],
    ["403", refusal(403), "You don't have permission to do this."],
    ["422", refusal(422, "assigneeUserId"), "This person no longer takes leads."],
  ])("refusedAfterClose_%s_saysThatNothingWasAssignedAndWhy", async (_name, answer, reason) => {
    await assignAndAnswer(answer, true);

    const notice = screen.getByRole("alert");
    expect(within(notice).getByText("No lead was assigned. Your note is kept.")).toBeTruthy();
    expect(within(notice).getByText(reason)).toBeTruthy();
    expect(within(notice).getByText("Support code: c0ffee12")).toBeTruthy();
    // Nothing changed on the server: the rows are not read again, and the leads and the note wait for another try.
    expect(listLeads).toHaveBeenCalledTimes(1);
    expect(screen.getByText("2 leads selected")).toBeTruthy();
    expect(boxOf("SV-E2EA-L007").disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Assign selected" }));
    const again = await screen.findByRole("dialog", { name: "Assign 2 leads" });
    expect((within(again).getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement).value).toBe("Chuyển lead");
    expect(screen.queryByText("No lead was assigned. Your note is kept.")).toBeNull();
  });

  it("refusedWhileOpen_saysItInTheDialogOnly", async () => {
    await assignAndAnswer(refusal(400, "note"), false);
    expect(within(screen.getByRole("dialog")).getByText("The note is not valid.")).toBeTruthy();
    expect(screen.queryByText("No lead was assigned. Your note is kept.")).toBeNull();
  });

  it("refusedAfterClose_noticeCanBeDismissed", async () => {
    await assignAndAnswer(refusal(403), true);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("No lead was assigned. Your note is kept.")).toBeNull();
  });
});

describe("LeadListView, what a selection and a result belong to (SV-297 c; spec 6.2, AC-16)", () => {
  const ASSIGNED = "scope=all&status=ASSIGNED";

  beforeEach(() => {
    vi.mocked(listLeads).mockReset().mockImplementation(async () => listAnswer());
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
    vi.mocked(assignLeads).mockReset();
    tabDrafts.resetFor(null);
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("selection_urlChangedAndBack_isEmpty", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    const view = renderList();
    await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
    fireEvent.click(boxOf("SV-E2EA-L007"));
    expect(screen.getByText("1 lead selected")).toBeTruthy();

    // No answer arrives any more, so the rows of the first URL are still the ones selected on when it comes back.
    vi.mocked(listLeads).mockReturnValue(new Promise(() => undefined));
    showAs(["SALE_LEADER"], "scope=all&status=CONTACTED");
    await act(async () => view.rerender(list()));
    expect(screen.queryByText(/leads? selected$/)).toBeNull();
    showAs(["SALE_LEADER"], ASSIGNED);
    await act(async () => view.rerender(list()));
    expect(screen.getAllByRole("checkbox", { name: "Select SV-E2EA-L007" }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/leads? selected$/)).toBeNull();
    expect(boxOf("SV-E2EA-L007").checked).toBe(false);
  });

  it("result_urlChangedAndBack_isGone", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    const result: AssignLeadsResult = { results: [{ leadId: "L007", outcome: "ASSIGNED" }, { leadId: "L009", outcome: "ASSIGNED" }] };
    vi.mocked(assignLeads).mockResolvedValue({ ok: true, status: 200, replayed: false, data: result });
    const view = renderList();
    fireEvent.click(within(await selectAndOpen()).getByRole("button", { name: "Assign" }));
    await screen.findByRole("region", { name: "Assignment result" });

    showAs(["SALE_LEADER"], "scope=all&status=CONTACTED");
    await act(async () => view.rerender(list()));
    expect(screen.queryByRole("region", { name: "Assignment result" })).toBeNull();
    showAs(["SALE_LEADER"], ASSIGNED);
    await act(async () => view.rerender(list()));
    expect(screen.queryByRole("region", { name: "Assignment result" })).toBeNull();
  });

  it("selectionAndNote_leaveNothingInTheUrlOrTheBrowserStorage", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    const url = window.location.href;
    const replace = vi.spyOn(navigation.router, "replace");
    const history = [vi.spyOn(window.history, "pushState"), vi.spyOn(window.history, "replaceState")];
    vi.mocked(assignLeads).mockResolvedValue({ ok: false, kind: "network" });
    renderList();
    fireEvent.click(within(await selectAndOpen()).getByRole("button", { name: "Assign" }));
    await screen.findByText(/We could not tell whether the leads were assigned\./);

    expect(replace).not.toHaveBeenCalled();
    for (const call of history) expect(call).not.toHaveBeenCalled();
    expect(window.location.href).toBe(url);
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });
});

describe("LeadListView, the assign dialog of a user who may no longer assign (SV-297)", () => {
  const ASSIGNED = "scope=all&status=ASSIGNED";
  const forbidden = { ok: false as const, kind: "http" as const, status: 403, code: "ACCESS_DENIED", fieldErrors: [], correlationId: "c0ffee12" };

  beforeEach(() => {
    vi.mocked(listLeads).mockReset().mockImplementation(async () => listAnswer());
    vi.mocked(listWards).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: STAFF });
    vi.mocked(assignLeads).mockReset();
    tabDrafts.resetFor(null);
  });

  /** A token refresh says the signed-in leader is a Sale now, who lands on My Leads (W11-23), or a leader again. */
  async function roleBecomes(view: ReturnType<typeof renderList>, role: "SALE" | "SALE_LEADER") {
    showAs([role], ASSIGNED);
    await act(async () => view.rerender(list()));
  }

  it("dialogOpen_leaderBecomesSale_closesAndKeepsTheNote", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    const view = renderList();
    await selectAndOpen();

    await roleBecomes(view, "SALE");
    expect(screen.queryByRole("dialog")).toBeNull();

    // A leader again: the dialog does not come back by itself, and the note typed before is there.
    await roleBecomes(view, "SALE_LEADER");
    expect(screen.queryByRole("dialog")).toBeNull();
    await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
    fireEvent.click(boxOf("SV-E2EA-L007"));
    fireEvent.click(screen.getByRole("button", { name: "Assign selected" }));
    const again = await screen.findByRole("dialog", { name: "Assign 1 lead" });
    expect((within(again).getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement).value).toBe("Chuyển lead");
  });

  it("requestOnItsWay_leaderBecomesSale_theRefusalIsSaidAboveTheList", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    let land: (result: ApiResult<AssignLeadsResult>) => void = () => undefined;
    vi.mocked(assignLeads).mockReturnValue(new Promise((resolve) => (land = resolve)));
    const view = renderList();
    fireEvent.click(within(await selectAndOpen()).getByRole("button", { name: "Assign" }));
    await vi.waitFor(() => expect(assignLeads).toHaveBeenCalledTimes(1));

    await roleBecomes(view, "SALE");
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => land(forbidden));
    expect(within(screen.getByRole("alert")).getByText("No lead was assigned. Your note is kept.")).toBeTruthy();
  });

  it("dialogOpen_theListIsRefused_closes", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    renderList();
    await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
    // The tab is shown again: a read starts, and the user opens the dialog before its answer.
    let land: (answer: ApiResult<LeadPage>) => void = () => undefined;
    vi.mocked(listLeads).mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await selectAndOpen();

    await act(async () => land(forbidden));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("You don't have permission to do this.")).toBeTruthy();
  });

  it("dialogOpen_theListCannotBeRead_stays", async () => {
    showAs(["SALE_LEADER"], ASSIGNED);
    renderList();
    await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" });
    let land: (answer: ApiResult<LeadPage>) => void = () => undefined;
    vi.mocked(listLeads).mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    const dialog = await selectAndOpen();

    await act(async () => land({ ok: false, kind: "http", status: 503, fieldErrors: [] }));
    expect(screen.getByRole("dialog")).toBe(dialog);
  });
});
