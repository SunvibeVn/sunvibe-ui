import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import { type ListFilterChange, type ListState, parseListState } from "../lib/list-url-state";
import { type Viewer, viewerOf } from "../lib/viewer";

// Edges only: the signed-in user and the two list calls of "All Leads".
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
  listWards: vi.fn(),
  listAssignees: vi.fn(),
}));

import { listAssignees, listWards } from "../services/owner-leads-api";

import { LeadFilters } from "./lead-filters";

const SALE = viewerOf(["SALE"]);
const LEADER = viewerOf(["SALE_LEADER"]);

/** The list state the page reads from its URL for this viewer. */
const stateOf = (query: string, viewer: Viewer): ListState => parseListState(new URLSearchParams(query), viewer);

function renderFilters(state: ListState, viewer: Viewer) {
  const onFilter = vi.fn<(change: ListFilterChange) => void>();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LeadFilters state={state} viewer={viewer} rows={[]} onFilter={onFilter} />
    </NextIntlClientProvider>,
  );
  return onFilter;
}

const box = (name: string): HTMLInputElement => screen.getByRole("checkbox", { name }) as HTMLInputElement;

describe("LeadFilters", () => {
  beforeEach(() => {
    vi.mocked(listWards).mockReset();
    vi.mocked(listAssignees).mockReset();
  });

  it("reads the wards and assignees again once the session is back after an outage (SV-200)", async () => {
    vi.mocked(listWards).mockResolvedValue({ ok: false, kind: "network" });
    vi.mocked(listAssignees).mockResolvedValue({ ok: false, kind: "unavailable" });
    const filters = () => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <LeadFilters state={stateOf("scope=all", LEADER)} viewer={LEADER} rows={[]} onFilter={() => undefined} />
      </NextIntlClientProvider>
    );
    session.status = "unavailable";
    const { rerender } = render(filters());
    await act(async () => undefined);
    vi.mocked(listWards).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [{ code: "20194", name: "Hòa Xuân", type: "WARD" }] });
    vi.mocked(listAssignees).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    session.status = "signed-in";
    rerender(filters());
    expect(await screen.findByRole("option", { name: /Hòa Xuân/ })).toBeTruthy();
    expect(listAssignees).toHaveBeenCalledTimes(2);
  });

  it("a read after an outage without an answer keeps both lists; a refusal takes the staff names away (SV-200)", async () => {
    const staff = [{ userId: "u-sale", fullName: "Lan Nguyen" }] as never;
    vi.mocked(listWards).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [{ code: "20194", name: "Hòa Xuân", type: "WARD" }] });
    vi.mocked(listAssignees).mockResolvedValue({ ok: true, status: 200, replayed: false, data: staff });
    const filters = () => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <LeadFilters state={stateOf("scope=all", LEADER)} viewer={LEADER} rows={[]} onFilter={() => undefined} />
      </NextIntlClientProvider>
    );
    session.status = "signed-in";
    const { rerender } = render(filters());
    await screen.findByRole("option", { name: /Hòa Xuân/ });
    const outage = async () => {
      session.status = "unavailable";
      rerender(filters());
      session.status = "signed-in";
      await act(async () => rerender(filters()));
    };

    vi.mocked(listWards).mockResolvedValue({ ok: false, kind: "network" });
    vi.mocked(listAssignees).mockResolvedValue({ ok: false, kind: "network" });
    await outage();
    expect(listAssignees).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("option", { name: /Hòa Xuân/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Lan Nguyen/ })).toBeTruthy();

    vi.mocked(listAssignees).mockResolvedValue({ ok: false, kind: "http", status: 403, code: "ACCESS_DENIED", fieldErrors: [] });
    await outage();
    expect(screen.queryByRole("option", { name: /Lan Nguyen/ })).toBeNull();
  });

  it("shows a SALE on My Leads the open statuses ticked, no Unassigned, and nothing to clear", () => {
    renderFilters(stateOf("scope=mine", SALE), SALE);

    for (const name of ["Assigned", "Contacted", "Survey Scheduled", "Qualified", "On Hold"]) expect(box(name).checked).toBe(true);
    for (const name of ["Duplicate", "Declined", "Owner Withdrawn"]) expect(box(name).checked).toBe(false);
    expect(screen.queryByRole("checkbox", { name: "Unassigned" })).toBeNull();
    expect(box("Show closed leads").checked).toBe(false);
    expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
    // Ward and assignee belong to "All Leads": neither list is asked for.
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(listWards).not.toHaveBeenCalled();
  });

  it("sends the status set without a box the user unticks, and all three closed ones for Show closed leads", () => {
    const onFilter = renderFilters(stateOf("scope=mine", SALE), SALE);

    fireEvent.click(box("Contacted"));
    expect(onFilter).toHaveBeenLastCalledWith({ statuses: ["ASSIGNED", "SURVEY_SCHEDULED", "QUALIFIED", "ON_HOLD"] });

    fireEvent.click(box("Show closed leads"));
    const last = onFilter.mock.lastCall?.[0];
    expect([...(last?.statuses ?? [])].sort()).toEqual(
      ["ASSIGNED", "CONTACTED", "SURVEY_SCHEDULED", "QUALIFIED", "ON_HOLD", "DUPLICATE", "REJECTED", "WITHDRAWN"].sort(),
    );
  });

  it("shows Show closed leads half ticked for some closed statuses, and a Clear filters link back to the tab", () => {
    renderFilters(stateOf("scope=mine&status=ASSIGNED&status=DUPLICATE", SALE), SALE);

    expect(box("Show closed leads").indeterminate).toBe(true);
    expect(screen.getByRole("link", { name: "Clear filters" }).getAttribute("href")).toBe("/workspace/owner-leads?scope=mine");
  });

  it("lets a leader on All Leads pick a ward and an assignee from the loaded lists", async () => {
    vi.mocked(listWards).mockResolvedValue({
      ok: true,
      status: 200,
      replayed: false,
      data: [{ code: "20194", name: "Hải Châu", type: "WARD" }],
    });
    vi.mocked(listAssignees).mockResolvedValue({
      ok: true,
      status: 200,
      replayed: false,
      data: [{ userId: "u-lan", fullName: "Lan Nguyen", roles: ["SALE"] }],
    });
    const onFilter = renderFilters(stateOf("scope=all", LEADER), LEADER);

    expect(await screen.findByRole("option", { name: "Ward Hải Châu" })).toBeTruthy();
    expect(await screen.findByRole("option", { name: "Lan Nguyen · Sale" })).toBeTruthy();
    expect(box("Unassigned").checked).toBe(true);

    fireEvent.change(screen.getByRole("combobox", { name: "Ward / commune" }), { target: { value: "20194" } });
    expect(onFilter).toHaveBeenLastCalledWith({ ward: "20194" });

    fireEvent.change(screen.getByRole("combobox", { name: "Assignee" }), { target: { value: "u-lan" } });
    expect(onFilter).toHaveBeenLastCalledWith({ assignee: "u-lan" });
  });

  it("says so when the wards or the staff list cannot be loaded", async () => {
    vi.mocked(listWards).mockResolvedValue({ ok: false, kind: "network" });
    vi.mocked(listAssignees).mockResolvedValue({ ok: false, kind: "http", status: 500, fieldErrors: [] });

    renderFilters(stateOf("scope=all", LEADER), LEADER);

    expect(await screen.findByText("Could not load the wards and communes.")).toBeTruthy();
    expect(await screen.findByText("Could not load the staff list.")).toBeTruthy();
    // The selects stay usable with "any".
    expect((screen.getByRole("combobox", { name: "Ward / commune" }) as HTMLSelectElement).value).toBe("");
  });

  // design-system-foundation spec 4.5, 4.10: the shared selects on the navy filter bar (owner 2026-10-23, L-3) carry the
  // two-colour focus, whose white band shows on navy where a green outline alone would not.
  it("leadFilters_navyBarSelectsShowTheTwoColourFocus", async () => {
    vi.mocked(listWards).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });

    renderFilters(stateOf("scope=all", LEADER), LEADER);

    for (const name of ["Ward / commune", "Assignee"]) {
      const select = await screen.findByRole("combobox", { name });
      expect(select.closest(".bg-navy-950")).not.toBeNull();
      const tokens = (select.getAttribute("class") ?? "").split(/\s+/);
      expect(tokens).toEqual(
        expect.arrayContaining(["focus:outline-focus", "focus:outline-offset-0", "focus:ring-4", "focus:ring-surface"]),
      );
      expect(tokens).not.toContain("focus:outline-none");
    }
  });
});

describe("the request code field (SV-198)", () => {
  const CODE = "SV-AB2C-DE3F";
  const INVALID = "Enter a whole request code, like SV-XXXX-XXXX.";
  const field = (): HTMLInputElement => screen.getByRole("textbox", { name: "Request code" }) as HTMLInputElement;
  const find = () => fireEvent.click(screen.getByRole("button", { name: "Find" }));

  it("asks for the code in its one form, also when it was typed in small letters", async () => {
    const onFilter = renderFilters(stateOf("scope=mine", SALE), SALE);
    fireEvent.change(field(), { target: { value: " sv-ab2c-de3f " } });
    expect(onFilter).not.toHaveBeenCalled();
    find();
    await vi.waitFor(() => expect(onFilter).toHaveBeenCalledWith({ code: CODE }));
    expect(onFilter).toHaveBeenCalledTimes(1);
  });

  // A phone number never reaches a URL, and there is no search by phone or name yet.
  it.each(["0912345678", "Nguyen Van A", "SV-AB2C", ""])("refuses %j on the page: nothing is asked for", async (typed) => {
    const onFilter = renderFilters(stateOf("scope=mine", SALE), SALE);
    fireEvent.change(field(), { target: { value: typed } });
    find();

    expect(await screen.findByText(INVALID)).toBeTruthy();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(field().getAttribute("aria-describedby") ?? "")?.textContent).toBe(INVALID);
    expect(field().value).toBe(typed);
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(onFilter).not.toHaveBeenCalled();

    fireEvent.change(field(), { target: { value: `${typed}S` } });
    expect(screen.queryByText(INVALID)).toBeNull();
  });

  it("shows the code of the URL with every status ticked and a Clear filters link", () => {
    renderFilters(stateOf(`scope=mine&code=${CODE}`, SALE), SALE);
    expect(field().value).toBe(CODE);
    for (const name of ["Assigned", "On Hold", "Duplicate", "Show closed leads"]) expect(box(name).checked).toBe(true);
    expect(screen.getByRole("link", { name: "Clear filters" }).getAttribute("href")).toBe("/workspace/owner-leads?scope=mine");
  });

  it("drops the code when the field is emptied and Find is pressed", async () => {
    const onFilter = renderFilters(stateOf(`scope=mine&code=${CODE}`, SALE), SALE);
    fireEvent.change(field(), { target: { value: " " } });
    find();
    await vi.waitFor(() => expect(onFilter).toHaveBeenCalledWith({ code: null }));
    expect(screen.queryByText(INVALID)).toBeNull();
  });

  const ui = (query: string, viewer = SALE) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LeadFilters state={stateOf(query, viewer)} viewer={viewer} rows={[]} onFilter={vi.fn()} />
    </NextIntlClientProvider>
  );

  it("starts over in every status when Find is pressed again on the code of a narrowed list", async () => {
    const onFilter = renderFilters(stateOf(`scope=mine&code=${CODE}&status=REJECTED`, SALE), SALE);
    find();
    await vi.waitFor(() => expect(onFilter).toHaveBeenCalledWith({ code: CODE }));
  });

  it.each([
    ["Clear filters or Back", `scope=mine&code=${CODE}`, "scope=mine"],
    ["a tab switch", "scope=all", "scope=mine"],
  ])("drops a refused text and its message on %s", async (_, from, to) => {
    vi.mocked(listWards).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    vi.mocked(listAssignees).mockResolvedValue({ ok: true, status: 200, replayed: false, data: [] });
    const { rerender } = render(ui(from, LEADER));
    fireEvent.change(field(), { target: { value: "0912345678" } });
    find();
    await screen.findByText(INVALID);

    rerender(ui(to, LEADER));
    expect(field().value).toBe("");
    expect(screen.queryByText(INVALID)).toBeNull();
    expect(field().hasAttribute("aria-invalid")).toBe(false);
  });

  it("takes the focus once for a refused text, not again when the list is shown again after a lead", async () => {
    const view = (mode: "visible" | "hidden") => (
      <>
        <button type="button">Elsewhere</button>
        <Activity mode={mode}>{ui("scope=mine")}</Activity>
      </>
    );
    const { rerender } = render(view("visible"));
    fireEvent.change(field(), { target: { value: "0912345678" } });
    find();
    await screen.findByText(INVALID);
    await waitFor(() => expect(document.activeElement).toBe(field()));

    // Next keeps a route left by a client-side navigation mounted but hidden, and runs its effects again when shown.
    rerender(view("hidden"));
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    rerender(view("visible"));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("follows the URL: Clear filters or Back changes the field too", () => {
    const { rerender } = render(ui(`scope=mine&code=${CODE}`));
    rerender(ui("scope=mine"));
    expect(field().value).toBe("");
    rerender(ui(`scope=mine&code=${CODE}`));
    expect(field().value).toBe(CODE);
  });

  it("has no field name, so no native submit could put the text into a URL", () => {
    renderFilters(stateOf("scope=mine", SALE), SALE);
    expect(field().hasAttribute("name")).toBe(false);
  });
});
