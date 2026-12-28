import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { RequireSession, englishSessionTexts } from "@/features/auth/client";
import { type DraftKey, listFlash, tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";
import { instantToLocalInput } from "@/lib/format/vietnam-time";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

// Only the network, the router and the parts of other features are fakes: the session, the API client, the drafts, the
// lead page, its survey section and the dialog are the real ones.
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));
vi.mock("@/features/brokerage-agreement", () => ({ EligibilitySection: () => null }));
vi.mock("@/features/inventory-intake", () => ({ IntakeSection: () => null }));

import { LeadDetailView } from "./lead-detail-view";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const USER = "01JE2EUSERA0000000000000AA";
const LEAD = "01JE2EHEAD0000000000000013";
const REVISION = "01JE2ECHECKLIST00000000001";
const REASON = "The owner found damp behind the wardrobe";
const DRAFT = { userId: USER, leadId: LEAD, form: "surveyRequalify" } as const;

type Answer = { status: number; body?: unknown } | "never";
/**
 * `mark` answers the requalification, `survey` whether the block can be read, `allowed` whether it allows a mark. With
 * `older` the History has an older page, which answers that status. `leadGate` holds the answer of the lead until it resolves.
 * `block` adds to the survey block, and `override` is one test's own answers.
 */
const server = { block: {} as Record<string, unknown>, override: null as ((method: string, path: string, query?: URLSearchParams) => Promise<Response> | null) | null, mark: { status: 200 } as Answer, survey: 200, lead: 200, allowed: true, older: null as number | null, leadGate: null as Promise<void> | null };

/** Ends a mark that got no answer: while an action is on its way, React ends none of the actions of the tests after it. */
let releaseMark: (() => void) | null = null;

async function answer(request: Request): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const json = (status: number, body: unknown = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (pathname.endsWith("/auth/session/refresh")) {
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: USER, fullName: "Anh Sale", roles: ["SALE"] } });
  }
  const own = server.override?.(request.method, pathname, searchParams) ?? null;
  if (own !== null) return own;
  if (pathname.endsWith("/requalification")) {
    if (server.mark !== "never") return json(server.mark.status, server.mark.body);
    return new Promise((resolve) => (releaseMark = () => resolve(json(503))));
  }
  if (pathname.endsWith("/survey")) {
    const requalification = server.allowed ? { allowed: true, checklistId: REVISION, expectedVersion: 4 } : { allowed: false, checklistId: null, expectedVersion: null };
    if (server.survey !== 200) return json(server.survey, { code: "X", correlationId: "c-survey" });
    return json(200, { leadId: LEAD, intentCycle: 1, appointments: [], resumptions: [], survey: { requalification }, ...server.block });
  }
  if (pathname.endsWith("/activities") && server.older !== null) {
    if (searchParams.has("cursor")) return json(server.older);
    const newest = { type: "NOTE_ADDED", occurredAt: "2026-12-01T01:00:00Z", note: "called", actorUserId: USER };
    return json(200, { items: [newest], totalElements: 2, hasMore: true, nextCursor: "2" });
  }
  if (pathname.endsWith(`/owner-leads/${LEAD}`)) {
    await server.leadGate;
    return json(server.lead, { id: LEAD, version: 1, requestCode: "SV-E2EA-AA2N", status: "QUALIFIED", intent: "LONG_TERM_RENT", duplicateCandidates: [] });
  }
  return json(200, { items: [] });
}

const showLead = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequireSession texts={englishSessionTexts}>
        <LeadDetailView leadId={LEAD} />
      </RequireSession>
    </NextIntlClientProvider>,
  );
async function openLead() {
  const page = showLead();
  await screen.findByRole("region", { name: "Survey" });
  return page;
}

const dialog = () => screen.getByRole<HTMLDialogElement>("dialog", { name: /Requalify|requalif/i });
const press = (scope: HTMLElement, name: string) => act(async () => void fireEvent.click(within(scope).getAllByRole("button", { name })[0]));

/** Opens the dialog and fills it, ready to send. */
async function fillRequalify() {
  fireEvent.click(await screen.findByRole("button", { name: "Requalify" }));
  const box = within(dialog());
  const labels = en.OwnerLeads.survey.requalifyDialog;
  const fill = (label: string, value: string) => fireEvent.change(box.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
  const kind = box.getByRole<HTMLSelectElement>("combobox");
  fireEvent.change(kind, { target: { value: kind.options[1].value } });
  fill(labels.reason, REASON);
  fill(labels.source, "Call with the owner");
  fill(labels.scope, "Bedroom");
  fill(labels.basisDate, "2026-11-01");
  fireEvent.click(box.getByRole("checkbox"));
}
const send = async () => press(dialog(), en.OwnerLeads.survey.requalifyDialog.submit);
const held = () => tabDrafts.get(DRAFT);

// jsdom has the dialog element but not its methods (as dialog.test.tsx stubs them).
beforeAll(() => {
  // jsdom lays nothing out: it has no scrollIntoView.
  Element.prototype.scrollIntoView = () => undefined;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  Object.assign(server, { mark: { status: 200 }, survey: 200, lead: 200, allowed: true, older: null, leadGate: null, block: {}, override: null });
  router.replace.mockClear();
  router.push.mockClear();
  tabDrafts.resetFor(null);
  listFlash.resetFor(null);
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(async () => {
  await act(async () => releaseMark?.());
  releaseMark = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LeadDetailView, the reason of a requalification (SV-158)", { timeout: 40_000 }, () => {
  it("requalifyDraft_leadGone_isForgotten", async () => {
    await openLead();
    await fillRequalify();
    expect(held()).toContain(REASON);
    server.mark = { status: 404 };
    await send();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(held()).toBeUndefined();
  });

  it("requalifyDraft_answerLostAndLeadGoneOnTheRead_isForgotten", async () => {
    await openLead();
    await fillRequalify();
    Object.assign(server, { mark: { status: 503 }, lead: 404, survey: 404 });
    await send();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(held()).toBeUndefined();
  });

  it("checklistDrafts_leadGoneOnTheRead_areForgottenWithTheTypedCorrection", async () => {
    const forms = ["checklist:C1:dimensions", "checklist:C1:dimensions:correction"] as const;
    for (const form of forms) tabDrafts.set({ userId: USER, leadId: LEAD, form }, "typed");
    await openLead();
    await fillRequalify();
    Object.assign(server, { mark: { status: 503 }, lead: 404, survey: 404 });
    await send();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(forms.map((form) => tabDrafts.get({ userId: USER, leadId: LEAD, form }))).toEqual([undefined, undefined]);
  });

  it("requalifyDraft_leadForbiddenOnTheRead_isForgotten_andTheChecklistEditsStay", async () => {
    const edits = { userId: USER, leadId: LEAD, form: "checklist:C1:dimensions" } as const;
    tabDrafts.set(edits, "typed");
    await openLead();
    await fillRequalify();
    expect(held()).toContain(REASON);
    Object.assign(server, { mark: { status: 503 }, lead: 403, survey: 403 });
    await send();
    expect(await screen.findByText(en.Session.forbiddenNotice)).toBeTruthy();
    expect(held()).toBeUndefined();
    expect(tabDrafts.get(edits)).toBe("typed");
  });

  it("requalifyDraft_onlyTheSurveyBlockForbidden_showsTheNotice_isForgotten_andTheChecklistEditsStay", async () => {
    const edits = { userId: USER, leadId: LEAD, form: "checklist:C1:dimensions" } as const;
    tabDrafts.set(edits, "typed");
    await openLead();
    await fillRequalify();
    expect(held()).toContain(REASON);
    Object.assign(server, { mark: { status: 503 }, survey: 403 });
    await send();
    expect(await screen.findByText(en.Session.forbiddenNotice)).toBeTruthy();
    // The lead was read all the same: nothing of it stays or comes back, as with any 403 of the page.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(document.body.textContent).not.toContain("SV-E2EA-AA2N");
    expect(held()).toBeUndefined();
    expect(tabDrafts.get(edits)).toBe("typed");
  });

  it("requalifyDrafts_surveyBlockForbiddenOnOpening_goForEveryLeadOfTheUser_andNoLeadShows", async () => {
    // The API says 403 when the account opens no lead at all; a lead it may not see is a 404.
    const other = { ...DRAFT, leadId: "01JE2EHEAD0000000000000015" };
    tabDrafts.set(DRAFT, "typed");
    tabDrafts.set(other, "typed for another lead");
    let answerLead = (): void => undefined;
    Object.assign(server, { survey: 403, leadGate: new Promise<void>((resolve) => (answerLead = resolve)) });
    showLead();
    expect(await screen.findByText(en.Session.forbiddenNotice)).toBeTruthy();
    expect(screen.getByText(/c-survey/)).toBeTruthy();
    // The lead is answered after that, and stays off the page.
    await act(async () => answerLead());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(document.body.textContent).not.toContain("SV-E2EA-AA2N");
    expect([tabDrafts.get(DRAFT), tabDrafts.get(other)]).toEqual([undefined, undefined]);
  });

  it("requalifyDraft_leadGone_keepsTheReasonOfAnotherLead", async () => {
    const other = { ...DRAFT, leadId: "01JE2EHEAD0000000000000015" };
    tabDrafts.set(other, "typed for another lead");
    server.lead = 404;
    showLead();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(tabDrafts.get(other)).toBe("typed for another lead");
  });

  it("requalifyDraft_onlyTheMarkForbidden_staysInTheDialog", async () => {
    await openLead();
    await fillRequalify();
    server.mark = { status: 403 };
    await send();
    await within(dialog()).findByRole("alert");
    expect(within(dialog()).getByDisplayValue(REASON)).toBeTruthy();
    expect(held()).toContain(REASON);
  });

  it("requalifyDraft_onlyAnOlderHistoryPageForbidden_isForgotten", async () => {
    server.older = 403;
    await openLead();
    await fillRequalify();
    expect(held()).toContain(REASON);
    await act(async () => void fireEvent.click(await screen.findByText(en.OwnerLeads.history.older, { selector: "button" })));
    expect(await screen.findByText(en.Session.forbiddenNotice)).toBeTruthy();
    expect(held()).toBeUndefined();
  });

  it("requalifyDraft_answerLostAndBlockNotRead_goesWithTheReadThatAllowsNoMark", async () => {
    await openLead();
    await fillRequalify();
    Object.assign(server, { mark: { status: 503 }, survey: 503 });
    await send();
    const labels = en.OwnerLeads.survey;
    await within(dialog()).findByText(labels.requalifyDialog.unknown);
    await press(dialog(), labels.form.close);
    // Nobody knows yet whether it was marked: the text stays.
    expect(held()).toContain(REASON);

    Object.assign(server, { survey: 200, allowed: false });
    await press(screen.getByRole("region", { name: "Survey" }), en.OwnerLeads.errors.retry);
    await waitFor(() => expect(held()).toBeUndefined());
  });

  it("requalifyDraft_answerLostAndStillAllowed_isKeptForTheNextOpening", async () => {
    await openLead();
    await fillRequalify();
    Object.assign(server, { mark: { status: 503 }, survey: 503 });
    await send();
    const labels = en.OwnerLeads.survey;
    await within(dialog()).findByText(labels.requalifyDialog.unknown);
    await press(dialog(), labels.form.close);
    server.survey = 200;
    await press(screen.getByRole("region", { name: "Survey" }), en.OwnerLeads.errors.retry);
    fireEvent.click(await screen.findByRole("button", { name: "Requalify" }));
    expect(within(dialog()).getByDisplayValue(REASON)).toBeTruthy();
  });

  it("requalifyDialog_noLongerAllowedWhileOpen_keepsTheTextToCopyFrom", async () => {
    await openLead();
    await fillRequalify();
    Object.assign(server, { mark: { status: 409, body: { code: "CONCURRENT_MODIFICATION" } }, allowed: false });
    await send();
    await within(dialog()).findByText(en.OwnerLeads.survey.requalifyDialog.noLonger);
    expect(within(dialog()).getByDisplayValue(REASON)).toBeTruthy();
  });

  it("requalifyDraft_isTaggedWithItsRevision_andReachesNoStorageOrConsole", async () => {
    const said = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    await openLead();
    await fillRequalify();
    expect(JSON.parse(held() ?? "{}")).toMatchObject({ version: REVISION, fields: { reason: REASON } });
    server.mark = { status: 503 };
    await send();
    await within(dialog()).findByRole("alert");
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(REASON);
    expect(JSON.stringify(said.map((spy) => spy.mock.calls))).not.toContain(REASON);
    // Also not the way a form without its action would write it.
    expect(window.location.search).toBe("");
    expect(decodeURIComponent(window.location.href)).not.toContain(REASON);
  });

  it("requalifyDialog_savedAndItsButtonGone_theFocusGoesToTheTitleOfTheSurvey", async () => {
    await openLead();
    const opener = await screen.findByRole("button", { name: "Requalify" });
    opener.focus();
    await fillRequalify();
    within(dialog()).getByRole("button", { name: en.OwnerLeads.survey.requalifyDialog.submit }).focus();
    server.allowed = false;
    await send();

    await screen.findByText(en.OwnerLeads.survey.saved);
    expect([screen.queryByRole("dialog"), screen.queryByRole("button", { name: "Requalify" })]).toEqual([null, null]);
    expect(opener.isConnected).toBe(false);
    const title = document.getElementById("survey-title");
    expect(title).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it("requalifyDialog_browserClosesItWhileSaving_comesBack", async () => {
    await openLead();
    await fillRequalify();
    server.mark = "never";
    await send();
    const open = dialog();
    await act(async () => open.close());
    expect(open.open).toBe(true);
    expect(within(open).getByDisplayValue(REASON)).toBeTruthy();
  });
});

/** Every form that keeps typed text for a lead; the type names one that is missing here. */
const LEAD_FORMS = Object.keys({
  activity: 0,
  entryStatus: 0,
  entryCallBack: 0,
  duplicate: 0,
  noteKey: 0,
  assignNote: 0,
  surveyBook: 0,
  surveyChange: 0,
  surveyConfirm: 0,
  surveyCancel: 0,
  surveyVisit: 0,
  surveyResume: 0,
  surveyRequalify: 0,
  requirement: 0,
  checklistIntake: 0,
} satisfies Record<Exclude<DraftKey["form"], "bulkAssignNote" | `checklist:${string}`>, 0>) as DraftKey["form"][];

describe("LeadDetailView, \"Owner confirmed\" of a booking (survey-schedule US-1 AC-5)", { timeout: 40_000 }, () => {
  const t = en.OwnerLeads.survey;
  const booking = () => screen.getByRole("dialog", { name: /^Book / });
  const tick = () => within(booking()).getByRole<HTMLInputElement>("checkbox", { name: t.form.ownerConfirmed });
  const accessNote = () => within(booking()).getByLabelText<HTMLTextAreaElement>(new RegExp(`^${t.form.accessNote}`));

  it("bookDialog_openedAgain_theTickIsOff_andTheTextStays", async () => {
    const noWards = async () => new Response("[]", { headers: { "Content-Type": "application/json" } });
    server.override = (_method, path) => (path.endsWith("/wards") ? noWards() : null);
    Object.assign(server, { allowed: false, block: { booking: { allowed: true, kind: "FIRST" } } });
    const { unmount } = await openLead();
    fireEvent.click(await screen.findByRole("button", { name: t.book }));
    fireEvent.change(accessNote(), { target: { value: "Ring the bell twice" } });
    fireEvent.click(tick());
    expect(tick().checked).toBe(true);
    await press(booking(), t.form.close);
    fireEvent.click(screen.getByRole("button", { name: t.book }));
    expect([tick().checked, accessNote().value]).toEqual([false, "Ring the bell twice"]);

    // The first visit was booked and made by someone else meanwhile: the owner's word was not for the second one.
    fireEvent.click(tick());
    await press(booking(), t.form.close);
    unmount();
    server.block = { booking: { allowed: true, kind: "RESURVEY" } };
    await openLead();
    fireEvent.click(await screen.findByRole("button", { name: t.bookResurvey }));
    expect([tick().checked, accessNote().value]).toEqual([false, "Ring the bell twice"]);
  });

  const FIRST = { booking: { allowed: true, kind: "FIRST" } };
  /** Opens the dialog on `block`, ticks the box and saves: refused as stale, after `meanwhile`. */
  async function saveAgainstAConflict(meanwhile: () => void, block: Record<string, unknown> = FIRST) {
    const json = async (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    const lead = { id: LEAD, version: 1, requestCode: "SV-E2EA-AA2N", status: "QUALIFIED", intent: "LONG_TERM_RENT", addressDetail: "1 Le Loi", wardCode: "W1", duplicateCandidates: [] };
    server.override = (method, path) => {
      if (path.endsWith("/wards")) return json(200, []);
      if (method === "POST" && path.endsWith("/survey-appointments")) {
        meanwhile();
        return json(409, { code: "CONCURRENT_MODIFICATION" });
      }
      return path.endsWith(`/owner-leads/${LEAD}`) ? json(200, lead) : null;
    };
    Object.assign(server, { allowed: false, block });
    await openLead();
    fireEvent.click(await screen.findByRole("button", { name: block === FIRST ? t.book : t.bookResurvey }));
    const reason = within(booking()).queryByLabelText(new RegExp(`^${t.form.resurveyReason}`));
    if (reason !== null) fireEvent.change(reason, { target: { value: "The roof was repaired" } });
    const start = instantToLocalInput(new Date(Date.now() + 86_400_000).toISOString());
    fireEvent.change(within(booking()).getByLabelText(new RegExp(`^${t.form.start.replace(/[()]/g, "\\$&")}`)), { target: { value: start } });
    fireEvent.click(tick());
    await press(booking(), t.form.save);
  }

  it("bookDialog_backAfterAFailedReadOfTheSurvey_keepsItsTick", async () => {
    await saveAgainstAConflict(() => (server.survey = 500));
    await screen.findByText(t.loadFailed);
    expect(screen.queryByRole("dialog", { name: /^Book / })).toBeNull();

    server.survey = 200;
    await press(screen.getByRole("region", { name: "Survey" }), en.OwnerLeads.errors.retry);
    await screen.findByRole("dialog", { name: /^Book / });
    // The same booking, never closed by the person: an unticked box here would book without the owner's word unseen.
    expect(tick().checked).toBe(true);
  });

  it("bookDialog_refusedAsStale_saveStaysClosedUntilTheSurveyIsReadAgain", async () => {
    let answerSurvey = (): void => undefined;
    const gate = new Promise<void>((resolve) => (answerSurvey = resolve));
    // Also when this test fails: an action that never ends holds those of the tests after it.
    releaseMark = () => answerSurvey();
    await saveAgainstAConflict(() => {
      const others = server.override;
      server.override = (method, path) => {
        if (!path.endsWith("/survey")) return others?.(method, path) ?? null;
        const block = { leadId: LEAD, appointments: [], resumptions: [], survey: {}, ...FIRST, intentCycle: 2 };
        return gate.then(() => new Response(JSON.stringify(block), { headers: { "Content-Type": "application/json" } }));
      };
    });
    const buttons = () => within(booking()).getAllByRole<HTMLButtonElement>("button").filter((button) => button.type === "submit");
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    // The lead was read again, the block was not: the tick on screen may be for a visit that is gone.
    expect(buttons().map((button) => button.disabled)).toEqual([true]);

    await act(async () => answerSurvey());
    await waitFor(() => expect(buttons().map((button) => button.disabled)).toEqual([false]));
    expect(tick().checked).toBe(false);
    expect(booking().textContent).toContain(t.form.ownerConfirmedOtherVisit);
  });

  const visit = (no: number) => ({ id: `01JE2EAPPT000000000000000${no}`, appointmentNo: no, kind: "FIRST", status: "VISITED", version: 2, startAt: "2026-12-01T02:00:00Z", durationMinutes: 60 });
  const resurvey = (...appointments: ReturnType<typeof visit>[]) => ({ booking: { allowed: true, kind: "RESURVEY" }, appointments });

  it.each([
    ["theFirstVisitWasMade", FIRST, resurvey(visit(1))],
    ["aReSurveyWasMade", resurvey(visit(1)), resurvey(visit(1), visit(2))],
    ["theRequirementChanged", FIRST, { ...FIRST, intentCycle: 2 }],
  ])("bookDialog_%sMeanwhile_theOwnersWordIsAskedForAgain", async (_case, before, after) => {
    await saveAgainstAConflict(() => (server.block = after), before);
    await waitFor(() => expect(tick().checked).toBe(false));
    expect(within(booking()).getAllByRole("status").map((entry) => entry.textContent)).toContain(t.form.ownerConfirmedOtherVisit);
    fireEvent.click(tick());
    expect(tick().checked).toBe(true);
    expect(booking().textContent).not.toContain(t.form.ownerConfirmedOtherVisit);
  });
});

describe("LeadDetailView, what an answer leaves of the typed text (SV-158)", { timeout: 40_000 }, () => {
  const OTHER_LEAD = "01JE2EHEAD0000000000000015";
  const EDITS = ["checklist:C1:dimensions", "checklist:C1:dimensions:correction"] as const;
  const notOfTheLead = ["bulkAssignNote", `${OTHER_LEAD} activity`, `${OTHER_LEAD} checklist:C2:terms`].sort();
  const all = [...LEAD_FORMS, ...EDITS, ...notOfTheLead].sort();
  /** What the tab keeps now: the forms of this lead, those of anything else with their lead. */
  const kept = () => {
    const names: string[] = [];
    tabDrafts.clearMatching(({ leadId, form }) => {
      names.push(leadId === "" || leadId === LEAD ? form : `${leadId} ${form}`);
      return false;
    });
    return names.sort();
  };
  const refuse = (status: number) =>
    Promise.resolve(new Response(JSON.stringify({ code: "X" }), { status, headers: { "Content-Type": "application/json" } }));
  const busyAnswer = () =>
    Promise.resolve(
      new Response(JSON.stringify({ code: "CHANGE_IN_PROGRESS" }), { status: 503, headers: { "Content-Type": "application/json", "Retry-After": "2" } }),
    );
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  beforeEach(() => {
    for (const form of [...LEAD_FORMS, ...EDITS]) tabDrafts.set({ userId: USER, leadId: LEAD, form }, "typed");
    // Read back as JSON by the note; the reason stays only while it is for the revision that takes a mark.
    tabDrafts.set({ userId: USER, leadId: LEAD, form: "noteKey" }, JSON.stringify(["key", "typed"]));
    tabDrafts.set(DRAFT, JSON.stringify({ fields: { reason: REASON }, version: REVISION }));
    tabDrafts.set({ userId: USER, leadId: OTHER_LEAD, form: "activity" }, "typed for another lead");
    tabDrafts.set({ userId: USER, leadId: OTHER_LEAD, form: "checklist:C2:terms" }, "typed for another lead");
    tabDrafts.set({ userId: USER, leadId: "", form: "bulkAssignNote" }, "typed on the list");
  });

  const markOf = async () => {
    await fillRequalify();
    await send();
  };
  const visit = { currentVisitId: "V1", appointments: [{ id: "V1", appointmentNo: 1, status: "VISITED", checklists: [{ id: "C1", checklistNo: 1 }] }] };

  // Whoever no longer holds the lead can send none of it.
  it.each([
    ["ofTheLead", "GET", `/owner-leads/${LEAD}`, {}, null],
    ["ofTheHistory", "GET", "/activities", {}, null],
    ["ofTheSurveyBlock", "GET", "/survey", {}, null],
    ["ofANote", "POST", "/activities", {}, () => press(document.body, en.OwnerLeads.history.save)],
    ["ofTheMark", "POST", "/requalification", {}, markOf],
    [
      "ofAChecklistStart",
      "POST",
      "/survey-appointments/V1/checklists",
      { ...visit, checklistStart: { allowed: true, visitAppointmentId: "V1", intakeDeclarationRequired: false, blockedBy: null } },
      () => press(document.body, "Start checklist (survey #1)"),
    ],
    [
      "ofARevisionStart",
      "POST",
      "/survey-checklists/C1/revisions",
      { ...visit, revisionStart: { allowed: true, checklistId: "C1", intakeRequired: false, blockedBy: null } },
      () => press(document.body, "Start revision #2"),
    ],
  ] as const)("typedText_404_%s_goesForThisLead_andOnlyForThisLead", async (_name, method, path, block, command) => {
    server.block = block;
    server.override = (sent, asked) => (sent === method && asked.endsWith(path) ? refuse(404) : null);
    if (command === null) showLead();
    else {
      await openLead();
      expect(kept()).toEqual(all);
      await command();
    }
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    await settle();
    expect(kept()).toEqual(notOfTheLead);
  });

  it.each([
    ["ofTheLead", `/owner-leads/${LEAD}`],
    ["ofTheHistory", "/activities"],
    ["ofTheSurveyBlock", "/survey"],
  ])("typedText_403_%s_dropsTheReasonOnly", async (_name, path) => {
    server.override = (_method, asked) => (asked.endsWith(path) ? refuse(403) : null);
    showLead();
    expect(await screen.findByText(en.Session.forbiddenNotice)).toBeTruthy();
    await settle();
    expect(kept()).toEqual(all.filter((form) => form !== "surveyRequalify"));
  });

  it.each([
    ["403", () => refuse(403)],
    ["409", () => refuse(409)],
    ["429", () => refuse(429)],
    ["503", () => refuse(503)],
    ["noConnection", () => Promise.reject(new TypeError("Failed to fetch"))],
  ] as const)("typedText_%sOfANote_dropsNothing", async (_name, answered) => {
    let sent = 0;
    server.override = (method, path) => (method === "POST" && path.endsWith("/activities") ? (sent++, answered()) : null);
    await openLead();
    await press(document.body, en.OwnerLeads.history.save);
    await settle();
    expect(sent).toBe(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(kept()).toEqual(all);
  });

  // Per command: the server is busy, took nothing and names the time to wait (SV-485).
  it.each([
    ["aNote", "/activities", null, en.OwnerLeads.history.save],
    [
      "aRevisionStart",
      "/survey-checklists/C1/revisions",
      { ...visit, revisionStart: { allowed: true, checklistId: "C1", intakeRequired: false, blockedBy: null } },
      "Start revision #2",
    ],
  ] as const)("typedText_busyServer_%s_saysHowLongToWait_andDropsNothing", async (_name, path, block, button) => {
    if (block !== null) server.block = block;
    server.override = (method, asked) => (method === "POST" && asked.endsWith(path) ? busyAnswer() : null);
    await openLead();
    await press(document.body, button);
    await settle();
    expect(screen.getAllByRole("alert").some((alert) => alert.textContent?.includes("Wait 2 seconds, then try again."))).toBe(true);
    expect(kept()).toEqual(all);
  });

  it("typedText_404OfTheOverlapWarning_dropsNothing_andTheDialogStays", async () => {
    server.block = { booking: { allowed: true, kind: "FIRST", blockedBy: null } };
    let asked = 0;
    server.override = (_method, path) => {
      if (path.endsWith("/wards")) return Promise.resolve(new Response("[]", { headers: { "Content-Type": "application/json" } }));
      return path.endsWith("/survey-overlaps") ? (asked++, refuse(404)) : null;
    };
    await openLead();
    fireEvent.click(await screen.findByRole("button", { name: en.OwnerLeads.survey.book }));
    fireEvent.change(screen.getByLabelText(/^Start/), { target: { value: "2036-01-10T09:00" } });
    expect(await screen.findByText(en.OwnerLeads.survey.overlap.failed)).toBeTruthy();
    expect(asked).toBeGreaterThan(0);
    expect(router.replace).not.toHaveBeenCalled();
    expect(kept()).toEqual(all);
  });
});

describe("LeadDetailView, a read asked for while an older one is on its way (SV-158)", { timeout: 40_000 }, () => {
  const ACTIVITY = { userId: USER, leadId: LEAD, form: "activity" } as const;
  const HISTORY = "/activities";
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const shown = (text: string) => (document.body.textContent ?? "").includes(text);
  /** Whether the lead shows, whether the forbidden notice does, and how often the page left for the list. */
  const page = () => ({ lead: shown("SV-E2EA-AA2N"), forbidden: shown(en.Session.forbiddenNotice), left: router.replace.mock.calls.length });
  const STAYS = { lead: true, forbidden: false, left: 0 };
  const NOTICE = { lead: false, forbidden: true, left: 0 };
  /** Sends the typed note, once the command before it is over. */
  const saveNote = async () => {
    const save = await waitFor(() => {
      const button = screen.getByRole<HTMLButtonElement>("button", { name: en.OwnerLeads.history.save });
      expect(button.disabled).toBe(false);
      return button;
    });
    await act(async () => void fireEvent.click(save));
  };

  /** The reads that are held, in the order they were sent. */
  let held: ((response: Response) => void)[] = [];
  /** How often the page asked for the newest entries: every read of the page after a command asks for them again. */
  let historyReads = 0;
  let show: (mode: "visible" | "hidden") => Promise<void>;
  const answerRead = async (index: number, status: number, body: unknown = { code: "X" }) => {
    await act(async () => held[index](json(status, body)));
    await settle();
  };

  /** Every note is refused, after which the page reads all it shows again; `read` answers the reads. */
  async function open(read: (path: string) => Promise<Response> | null) {
    tabDrafts.set(ACTIVITY, "typed");
    server.override = (method, path) => {
      if (method === "POST" && path.endsWith(HISTORY)) return Promise.resolve(json(409, { code: "CONCURRENT_MODIFICATION" }));
      if (path.endsWith(HISTORY)) historyReads += 1;
      return read(path);
    };
    // In the `Activity` with which Next hides a route that was left and shows it again on Back.
    const at = (mode: "visible" | "hidden") => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <Activity mode={mode}>
            <LeadDetailView leadId={LEAD} />
          </Activity>
        </RequireSession>
      </NextIntlClientProvider>
    );
    const { rerender } = render(at("visible"));
    await screen.findByRole("region", { name: "Survey" });
    show = (mode) => act(async () => rerender(at(mode)));
  }
  const hold = () => new Promise<Response>((resolve) => held.push(resolve));

  beforeEach(() => {
    held = [];
    historyReads = 0;
  });
  // Reads of one lead share a request: one that is never answered would hold up the next test.
  afterEach(async () => {
    for (const release of held) release(json(503, {}));
    await settle();
  });

  // The two reads of the lead, and those of its survey block, are one request, so what an older one is told reaches both.
  it.each([
    ["ofTheLead", 403, `/owner-leads/${LEAD}`, NOTICE],
    ["ofTheLead", 404, `/owner-leads/${LEAD}`, { ...STAYS, lead: false, left: 1 }],
    ["ofTheSurveyBlock", 403, "/survey", NOTICE],
    ["ofTheSurveyBlock", 404, "/survey", { ...STAYS, lead: false, left: 1 }],
  ])("olderRead_%s_refusedWith%s_counts", async (_name, status, path, after) => {
    let answers: "ok" | "failed" | "held" = "ok";
    await open((asked) => {
      if (!asked.endsWith(path) || answers === "ok") return null;
      return answers === "failed" ? Promise.resolve(json(503, { code: "X", correlationId: "c-503" })) : hold();
    });
    // A read that fails leaves a retry on the page: the retry is the older read, the one after another note the newer.
    answers = "failed";
    await saveNote();
    await waitFor(() => expect(shown("c-503")).toBe(true));
    answers = "held";
    await press(document.body, en.OwnerLeads.errors.retry);
    const before = historyReads;
    await saveNote();
    await waitFor(() => expect(historyReads).toBeGreaterThan(before));
    await settle();
    expect([held.length, page()]).toEqual([1, STAYS]);

    await answerRead(0, status);
    expect(page()).toEqual(after);
  });

  // A start that the server answers with success after the person went on to another page (SV-491).
  describe("ofAStart", () => {
    const visited = { currentVisitId: "V1", appointments: [{ id: "V1", appointmentNo: 1, status: "VISITED", checklists: [{ id: "C1", checklistNo: 1 }] }] };
    const STARTS = [
      [
        "aChecklist",
        "/survey-appointments/V1/checklists",
        { ...visited, checklistStart: { allowed: true, visitAppointmentId: "V1", intakeDeclarationRequired: false, blockedBy: null } },
        "Start checklist (survey #1)",
      ],
      [
        "aRevision",
        "/survey-checklists/C1/revisions",
        { ...visited, revisionStart: { allowed: true, checklistId: "C1", intakeRequired: false, blockedBy: null } },
        "Start revision #2",
      ],
    ] as const;

    async function openAndStart(path: string, block: Record<string, unknown>, button: string) {
      server.block = block;
      await open(() => null);
      server.override = (method, asked) => (method === "POST" && asked.endsWith(path) ? hold() : null);
      await press(document.body, button);
      await waitFor(() => expect(held).toHaveLength(1));
    }

    it.each(STARTS)("%s_answeredWhileThePageIsHidden_movesNobody_andThePageShowsItLater", async (_name, path, block, button) => {
      await openAndStart(path, block, button);
      await show("hidden");
      await answerRead(0, 201, { checklist: { id: "C2" } });
      server.block = {
        currentVisitId: "V1",
        appointments: [{ ...visited.appointments[0], checklists: [{ id: "C2", checklistNo: 2 }] }],
        checklistStart: { allowed: false, intakeDeclarationRequired: false, blockedBy: null },
      };
      await show("visible");
      expect(await screen.findAllByRole("link", { name: "Open checklist #2" })).not.toHaveLength(0);
      expect(router.push).not.toHaveBeenCalled();
    });

    it.each(STARTS)("%s_answeredOnThePageShownAgain_opensIt", async (_name, path, block, button) => {
      await openAndStart(path, block, button);
      await show("hidden");
      await show("visible");
      await answerRead(0, 201, { checklist: { id: "C2" } });
      expect(router.push).toHaveBeenCalledTimes(1);
    });

    it.each(STARTS)("%s_startedOnScreen_opensIt", async (_name, path, block, button) => {
      await openAndStart(path, block, button);
      await answerRead(0, 201, { checklist: { id: "C2" } });
      expect(router.push.mock.calls).toEqual([[`/workspace/owner-leads/${LEAD}/survey-checklists/C2`]]);
    });
  });

  describe("ofTheHistory", () => {
    /** The page opens while its first read of the History is held, and a refused note asks for the newest entries again. */
    async function openWithTwoReads() {
      await open((asked) => (asked.endsWith(HISTORY) ? hold() : null));
      await saveNote();
      await waitFor(() => expect(held).toHaveLength(2));
      expect(page()).toEqual(STAYS);
    }
    const ENTRIES = {
      items: [{ type: "NOTE_ADDED", occurredAt: "2026-12-01T01:00:00Z", note: "called twice", actorUserId: USER }],
      totalElements: 1,
      hasMore: false,
      nextCursor: null,
    };

    it("theOlderForbidden_showsTheNotice_andTheNewerBringsNothingBack", async () => {
      await openWithTwoReads();
      await answerRead(0, 403);
      expect(page()).toEqual(NOTICE);
      await answerRead(1, 200, ENTRIES);
      expect([page(), shown("called twice")]).toEqual([NOTICE, false]);
    });

    it("theOlderForbidden_theNewerGone_whatWasTypedGoes_andTheNoticeStays", async () => {
      await openWithTwoReads();
      await answerRead(0, 403);
      await answerRead(1, 404);
      expect([page(), tabDrafts.get(ACTIVITY)]).toEqual([NOTICE, undefined]);
    });

    it("theOlderGone_leavesOnce_andWhatWasTypedGoes", async () => {
      await openWithTwoReads();
      await answerRead(0, 404);
      expect([page().lead, page().left, tabDrafts.get(ACTIVITY)]).toEqual([false, 1, undefined]);
      await answerRead(1, 404);
      expect(page().left).toBe(1);
    });

    it("theOlderNotAnswered_theNewerDecides", async () => {
      await openWithTwoReads();
      await answerRead(0, 503, { code: "X", correlationId: "c-older" });
      expect([shown("c-older"), page()]).toEqual([false, STAYS]);
      await answerRead(1, 403);
      expect(page()).toEqual(NOTICE);
    });

    it.each([403, 404])("theOlderAnswers%sAfterTheNewerSucceeded_changesNothing", async (status) => {
      await openWithTwoReads();
      await answerRead(1, 200, ENTRIES);
      await answerRead(0, status);
      expect([shown("called twice"), page(), tabDrafts.get(ACTIVITY)]).toEqual([true, STAYS, "typed"]);
    });

    it.each([403, 404])("ofAPageThatWasLeft_refusedWith%sWhileHidden_onlyDropsTheTypedText", async (status) => {
      const reason = JSON.stringify({ fields: { reason: REASON }, version: REVISION });
      tabDrafts.set(DRAFT, reason);
      await openWithTwoReads();
      await show("hidden");
      await answerRead(0, status);
      await answerRead(1, status);
      expect([page().forbidden, page().left]).toEqual([false, 0]);
      // As on a page that shows: a 403 drops the reason of the requalification, a 404 all that was typed for the lead.
      expect([tabDrafts.get(DRAFT), tabDrafts.get(ACTIVITY)]).toEqual([undefined, status === 403 ? "typed" : undefined]);
    });

    it.each([403, 404])("ofAPageThatWasLeft_refusedWith%sOnceShownAgain_changesNothing", async (status) => {
      await openWithTwoReads();
      await show("hidden");
      await show("visible");
      await waitFor(() => expect(page().lead).toBe(true));
      // The first read serves the page that is shown again too; the second was asked by the page that was left.
      await answerRead(1, status);
      expect(page()).toEqual(STAYS);
      await answerRead(0, 200, ENTRIES);
      expect(shown("called twice")).toBe(true);
    });
  });

  // A command that was sent before the page was left, and that the server answers with 404 after it (SV-491).
  describe("ofACommand", () => {
    const sendNote = () => saveNote();
    const sendMark = async () => {
      await fillRequalify();
      await send();
    };
    /** Opens the page and sends the command, whose answer is held. */
    async function openAndSend(path: string, command: () => Promise<void>) {
      await open(() => null);
      server.override = (method, asked) => (method === "POST" && asked.endsWith(path) ? hold() : null);
      await command();
      await waitFor(() => expect(held).toHaveLength(1));
    }

    it.each([
      ["aNote", HISTORY, sendNote],
      ["aMark", "/requalification", sendMark],
    ])("%s_goneWhileThePageIsHidden_onlyDropsTheTypedText", async (_name, path, command) => {
      await openAndSend(path, command);
      await show("hidden");
      await answerRead(0, 404);
      // Whoever went on to another page stays there, and the list has nothing to say when it is opened later.
      expect([page().left, listFlash.take(USER)]).toEqual([0, null]);
      // Also out of sight, nothing of the lead is left on the page.
      expect(page().lead).toBe(false);
      expect([tabDrafts.get(DRAFT), tabDrafts.get(ACTIVITY)]).toEqual([undefined, undefined]);
    });

    it("aNote_goneWhileTheForbiddenNoticeShows_onlyDropsTheTypedText", async () => {
      await open((asked) => (asked.endsWith(HISTORY) ? hold() : null));
      server.override = (method, asked) => (method === "POST" && asked.endsWith(HISTORY) ? hold() : null);
      await sendNote();
      await waitFor(() => expect(held).toHaveLength(2));
      await answerRead(0, 403);
      expect(page()).toEqual(NOTICE);
      await answerRead(1, 404);
      expect([page(), listFlash.take(USER), tabDrafts.get(ACTIVITY)]).toEqual([NOTICE, null, undefined]);
    });

    it("aNote_goneOnceThePageIsShownAgain_leavesForTheList", async () => {
      await openAndSend(HISTORY, sendNote);
      await show("hidden");
      await show("visible");
      await waitFor(() => expect(page().lead).toBe(true));
      await answerRead(0, 404);
      expect([page().left, listFlash.take(USER), tabDrafts.get(ACTIVITY)]).toEqual([1, "leadNotFound", undefined]);
    });
  });
});

describe("LeadDetailView, the notice of a read that failed (SV-158)", { timeout: 40_000 }, () => {
  const focusTarget = () => screen.getByText(en.Session.forbiddenNotice).closest('[tabindex="-1"]');
  /** The mark gets no answer, and the page, which then reads everything again, is refused. */
  async function refuseTheReads() {
    Object.assign(server, { mark: { status: 503 }, lead: 403, survey: 403 });
    await send();
    await screen.findByText(en.Session.forbiddenNotice);
  }

  it("forbidden_theFocusGoesToTheNotice_whenWhatHeldItIsGone", async () => {
    await openLead();
    await fillRequalify();
    within(dialog()).getByRole("checkbox").focus();
    await refuseTheReads();
    await waitFor(() => expect(document.activeElement).toBe(focusTarget()));
    expect(focusTarget()).not.toBeNull();
  });

  it("forbidden_theFocusStaysOnAControlOutsideThePage", async () => {
    const menu = document.body.appendChild(document.createElement("button"));
    menu.focus();
    try {
      Object.assign(server, { lead: 403, survey: 403 });
      showLead();
      await screen.findByText(en.Session.forbiddenNotice);
      runPendingEffects();
      expect(document.activeElement).toBe(menu);
    } finally {
      menu.remove();
    }
  });

  it("tryAgain_whileItReads_saysSo_andASecondFailureIsReadOutAgain", async () => {
    server.lead = 503;
    showLead();
    const failed = en.OwnerLeads.errors.loadFailed;
    const alert = (await screen.findByText(failed)).closest('[role="alert"]');
    const button = screen.getByRole("button", { name: en.OwnerLeads.errors.retry });
    button.focus();
    let answerLead = (): void => undefined;
    server.leadGate = new Promise<void>((resolve) => (answerLead = resolve));
    await act(async () => void fireEvent.click(button));
    expect([button.textContent, button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([
      en.OwnerLeads.detail.loading,
      "true",
      "true",
    ]);
    expect(document.activeElement).toBe(button);

    await act(async () => answerLead());
    await waitFor(() => expect(button.textContent).toBe(en.OwnerLeads.errors.retry));
    expect([button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([null, null]);
    const again = screen.getByText(failed).closest('[role="alert"]');
    expect([again !== null, again === alert]).toEqual([true, false]);
    runPendingEffects();
    expect(document.activeElement).toBe(button);
  });

  it("tryAgain_thatWorks_handsTheFocusToTheTitle", async () => {
    server.lead = 503;
    showLead();
    const button = await screen.findByRole("button", { name: en.OwnerLeads.errors.retry });
    // One alert, in no other live region: it is read out once.
    expect(button.closest("[aria-live]")).toBeNull();
    button.focus();
    server.lead = 200;
    await act(async () => void fireEvent.click(button));
    const title = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it("tryAgain_thatIsForbidden_handsTheFocusToTheNotice", async () => {
    server.lead = 503;
    showLead();
    const button = await screen.findByRole("button", { name: en.OwnerLeads.errors.retry });
    button.focus();
    server.lead = 403;
    await act(async () => void fireEvent.click(button));
    await screen.findByText(en.Session.forbiddenNotice);
    await waitFor(() => expect(document.activeElement).toBe(focusTarget()));
    expect(focusTarget()).not.toBeNull();
    expect(screen.queryByRole("button", { name: en.OwnerLeads.errors.retry })).toBeNull();
  });
});

describe("LeadDetailView, the call-back in the Lead block (acquisition-owner-lead-queue-ui DS-4, PD-5)", { timeout: 40_000 }, () => {
  const block = () => within(screen.getByRole("region", { name: en.OwnerLeads.detail.title }));
  const json = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  const leadWith = (nextActionAt: string | null, version = 1) => ({ id: LEAD, version, status: "CONTACTED", assignedUserId: USER, nextActionAt });
  const answerWith = (nextActionAt: string | null) => {
    server.override = (method, path) => {
      if (path.endsWith(`/owner-leads/${LEAD}`)) return json(200, { ...leadWith(nextActionAt), requestCode: "SV-E2EA-AA2N" });
      if (method !== "POST" || !path.endsWith("/activities")) return null;
      const activity = { type: "NOTE_ADDED", occurredAt: "2026-12-24T01:00:00Z", note: "called", actorUserId: USER, nextActionAt: "2099-01-01T03:00:00Z" };
      return json(201, { activity, lead: leadWith("2099-01-01T03:00:00Z", 2) });
    };
  };

  it("leadBlock_callBack_shownWithOverdue", async () => {
    answerWith("2026-12-01T02:00:00Z");
    const { unmount } = await openLead();
    expect(block().getByText("Call back").nextElementSibling?.textContent).toContain("01/12/2026 09:00");
    expect(block().getByText("Overdue")).toBeTruthy();
    unmount();

    answerWith("2099-01-01T02:00:00Z");
    await openLead();
    expect(block().getByText("Call back").nextElementSibling?.textContent).toBe("01/01/2099 09:00");
    expect(block().queryByText("Overdue")).toBeNull();
  });

  it("leadBlock_withoutCallBack_noEntry", async () => {
    answerWith(null);
    await openLead();
    expect(block().getByText("Created")).toBeTruthy();
    expect(block().queryByText("Call back")).toBeNull();
    expect(block().queryByText("Overdue")).toBeNull();
  });

  it("leadBlock_savedNote_showsTheNewTime", async () => {
    answerWith("2026-12-01T02:00:00Z");
    await openLead();
    await press(document.body, en.OwnerLeads.history.add);
    fireEvent.change(screen.getByLabelText(en.OwnerLeads.history.activityLabel), { target: { value: "called" } });
    fireEvent.change(screen.getByLabelText("Call back"), { target: { value: "2099-01-01T10:00" } });
    await press(document.body, en.OwnerLeads.history.save);
    await screen.findByText(en.OwnerLeads.history.saved);
    expect(block().getByText("Call back").nextElementSibling?.textContent).toBe("01/01/2099 10:00");
    expect(block().queryByText("Overdue")).toBeNull();
  });
});

describe("LeadDetailView, the older requirement changes (acquisition-owner-lead-queue IC-10 to IC-13)", { timeout: 40_000 }, () => {
  const labels = en.OwnerLeads.survey.requirementChanges;
  const ACTIVITY = { userId: USER, leadId: LEAD, form: "activity" } as const;
  const EDITS = { userId: USER, leadId: LEAD, form: "checklist:C1:dimensions" } as const;
  const OTHER_LEAD = { userId: USER, leadId: "01JE2EHEAD0000000000000015", form: "activity" } as const;
  const json = (status: number, body: unknown = { code: "X" }) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  /** The changes of the lead: `total` of them, the first to cycle 2. Its answer holds the 20 newest, oldest first. */
  let total = 45;
  let withTotal = true;
  const changeTo = (cycle: number) => ({
    fromIntent: "LONG_TERM_RENT",
    toIntent: "SHORT_TERM_RENT",
    newIntentCycle: cycle,
    reason: "Asked by the owner",
    basis: { confirmedOn: "2026-10-20", text: "Call with the owner" },
    actorName: "Anh Sale",
    occurredAt: "2026-10-21T02:00:00Z",
  });
  const span = (from: number, to: number) => Array.from({ length: Math.max(0, from - to + 1) }, (_, index) => from - index);
  const leadNow = () => ({
    id: LEAD,
    version: total,
    requestCode: "SV-E2EA-AA2N",
    status: "CONTACTED",
    assignedUserId: USER,
    intent: "LONG_TERM_RENT",
    createdAt: "2026-10-01T02:00:00Z",
    duplicateCandidates: [],
    intentChanges: span(total + 1, Math.max(2, total - 18)).reverse().map(changeTo),
    ...(withTotal && { intentChangesTotal: total }),
  });
  /** The cycles the page asked for older changes with. */
  let asked: number[] = [];
  /** How the next reads of older changes are answered; a held one waits in `held`. */
  let older: "ok" | "held" | number = "ok";
  let held: ((response: Response) => void)[] = [];
  const olderPage = (beforeCycle: number) => {
    const lowest = Math.max(2, beforeCycle - 20);
    return json(200, { items: span(beforeCycle - 1, lowest).map(changeTo), hasMore: lowest > 2 });
  };

  beforeEach(() => {
    total = 45;
    withTotal = true;
    asked = [];
    older = "ok";
    held = [];
    // The note row stands open with it.
    tabDrafts.set(ACTIVITY, "typed");
    server.override = (method, path, query) => {
      if (path.endsWith(`/owner-leads/${LEAD}`)) return Promise.resolve(json(200, leadNow()));
      if (path.endsWith("/intent-changes") && method === "GET") {
        const beforeCycle = Number(query?.get("beforeCycle"));
        asked.push(beforeCycle);
        if (older === "held") return new Promise((resolve) => held.push(resolve));
        return Promise.resolve(older === "ok" ? olderPage(beforeCycle) : json(older, { code: "X", correlationId: "c-older" }));
      }
      if (path.endsWith("/intent-changes")) {
        total += 1;
        // The lead without its changes, as the command answers it.
        return Promise.resolve(json(200, { ...leadNow(), intentChanges: undefined, intentChangesTotal: undefined }));
      }
      // Every note is refused, after which the page reads all it shows again.
      if (path.endsWith("/activities") && method === "POST") return Promise.resolve(json(409, { code: "CONCURRENT_MODIFICATION" }));
      return null;
    };
  });
  afterEach(async () => {
    for (const release of held) release(json(503));
    await settle();
  });

  /** The page in the `Activity` with which Next hides a route that was left and shows it again on Back. */
  async function open() {
    const at = (mode: "visible" | "hidden") => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <Activity mode={mode}>
            <LeadDetailView leadId={LEAD} />
          </Activity>
        </RequireSession>
      </NextIntlClientProvider>
    );
    const { rerender } = render(at("visible"));
    await screen.findByRole("region", { name: "Survey" });
    await screen.findByRole("button", { name: en.OwnerLeads.survey.requalify });
    return (mode: "visible" | "hidden") => act(async () => rerender(at(mode)));
  }
  /** The cycles of the changes on the page, from the top. */
  const shown = () => [...(document.body.textContent ?? "").matchAll(/Requirement cycle (\d+)/g)].map((match) => Number(match[1]));
  const count = () => screen.queryByText(/^(Showing the newest \d+ of|All) \d+ changes( are shown)?\.$/);
  const button = () => screen.queryByRole<HTMLButtonElement>("button", { name: labels.older });
  const showOlder = async () => {
    await act(async () => void fireEvent.click(button()!));
    await settle();
  };
  const answerOlder = async (index: number, response: Response) => {
    await act(async () => held[index](response));
    await settle();
  };
  /** Somebody else changed the requirement; the page reads everything again after its refused note. */
  const changedBySomebodyElse = async () => {
    total += 1;
    await press(document.body, en.OwnerLeads.history.save);
    await waitFor(() => expect(shown()[0]).toBe(total + 1));
    await settle();
  };

  describe("paging (IC-10)", () => {
    it("olderChanges_twoClicks_showAllBelowTheNewest_andTheButtonHandsItsFocusToTheCount", async () => {
      await open();
      expect([shown(), count()?.textContent, asked]).toEqual([span(46, 27), "Showing the newest 20 of 45 changes.", []]);
      expect(count()?.getAttribute("role")).toBe("status");

      const focused = vi.spyOn(HTMLElement.prototype, "focus");
      button()!.focus();
      await showOlder();
      expect([shown(), count()?.textContent]).toEqual([span(46, 7), "Showing the newest 40 of 45 changes."]);
      expect(document.activeElement).toBe(button());

      await showOlder();
      expect([shown(), count()?.textContent, button()]).toEqual([span(46, 2), "All 45 changes are shown.", null]);
      expect(document.activeElement).toBe(count());
      // The rows asked for stand above the line: the page does not scroll past them.
      expect(focused.mock.lastCall).toEqual([{ preventScroll: true }]);
      expect(asked).toEqual([27, 7]);
    });

    it("olderChanges_pressedTwice_asksOnce_andSaysThatItLoads", async () => {
      older = "held";
      await open();
      const pressed = button()!;
      pressed.focus();
      await act(async () => {
        fireEvent.click(pressed);
        fireEvent.click(pressed);
      });
      fireEvent.click(pressed);
      expect(asked).toEqual([27]);
      expect([pressed.textContent, pressed.disabled, pressed.getAttribute("aria-disabled"), pressed.getAttribute("aria-busy")]).toEqual([
        labels.olderLoading,
        false,
        "true",
        "true",
      ]);
      await answerOlder(0, olderPage(27));
      expect([shown().length, document.activeElement === pressed, pressed.textContent]).toEqual([40, true, labels.older]);
    });

    it.each([400, 429, 503])("olderChanges_failedWith%s_keepsTheRows_saysSo_andTheNextClickAsksAgain", async (status) => {
      await open();
      await showOlder();
      older = status;
      await showOlder();
      const alert = screen.getByText(labels.olderFailed).closest('[role="alert"]');
      expect(alert?.textContent).toContain("c-older");
      expect([shown(), router.replace.mock.calls.length]).toEqual([span(46, 7), 0]);

      older = "ok";
      await showOlder();
      expect([shown(), asked, screen.queryByText(labels.olderFailed)]).toEqual([span(46, 2), [27, 7, 7], null]);
    });
  });

  describe("nothing older (IC-11)", () => {
    it.each([
      ["asManyAsTheLeadGives", 20, true, 20],
      ["noTotal", 45, false, 20],
      ["noChanges", 0, true, 0],
    ])("olderChanges_%s_noCountAndNoButton", async (_name, changes, given, rows) => {
      total = changes;
      withTotal = given;
      await open();
      await settle();
      expect([shown().length, count(), button(), asked]).toEqual([rows, null, null, []]);
      expect(screen.queryByRole("heading", { name: labels.title }) === null).toBe(rows === 0);
    });
  });

  it("olderChanges_noCycleToAskFrom_saysHowManyAreShown_withoutAButton", async () => {
    const answers = server.override;
    server.override = (method, path, query) => {
      if (!path.endsWith(`/owner-leads/${LEAD}`)) return answers?.(method, path, query) ?? null;
      const lead = leadNow();
      return Promise.resolve(json(200, { ...lead, intentChanges: lead.intentChanges.map((change) => ({ ...change, newIntentCycle: undefined })) }));
    };
    await open();
    await settle();
    expect([count()?.textContent, button()]).toEqual(["Showing the newest 20 of 45 changes.", null]);
  });

  describe("a new change (IC-12)", () => {
    it("olderChanges_somebodyElseChangedTheRequirement_showsTheNewListOnly", async () => {
      await open();
      await showOlder();
      await changedBySomebodyElse();
      expect([shown(), count()?.textContent]).toEqual([span(47, 28), "Showing the newest 20 of 46 changes."]);
      await showOlder();
      expect([shown(), asked]).toEqual([span(47, 8), [27, 28]]);
    });

    it("olderChanges_ownChange_showsTheNewListOnly", async () => {
      await open();
      await showOlder();
      const texts = en.OwnerLeads.requirement;
      await press(document.body, texts.title);
      const box = within(screen.getByRole("dialog", { name: texts.title }));
      const fill = (label: string, value: string) => fireEvent.change(box.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
      fill(texts.newIntent, "SHORT_TERM_RENT");
      fireEvent.click(box.getByRole("checkbox"));
      fill(texts.reason, "Wants guests in the summer");
      fill(texts.basisDate, "2026-10-20");
      fill(texts.basisText, "Call with the owner");
      await act(async () => void fireEvent.click(box.getByRole("button", { name: en.OwnerLeads.survey.form.save })));
      await waitFor(() => expect(shown()[0]).toBe(47));
      expect([shown(), count()?.textContent]).toEqual([span(47, 28), "Showing the newest 20 of 46 changes."]);
    });

    it("olderChanges_onTheirWayWhenANewListComes_areDropped", async () => {
      older = "held";
      await open();
      await showOlder();
      await changedBySomebodyElse();
      await answerOlder(0, olderPage(27));
      expect([shown(), count()?.textContent, button()?.textContent]).toEqual([
        span(47, 28),
        "Showing the newest 20 of 46 changes.",
        labels.older,
      ]);
    });

    it.each([403, 404])("olderChanges_a%sOnItsWayWhenANewListComes_counts", async (status) => {
      older = "held";
      await open();
      await showOlder();
      await changedBySomebodyElse();
      await answerOlder(0, json(status));
      expect([shown(), router.replace.mock.calls.length]).toEqual([[], status === 404 ? 1 : 0]);
      expect(screen.queryByText(en.Session.forbiddenNotice) !== null).toBe(status === 403);
    });
  });

  describe("a refusal (IC-13)", () => {
    const kept = () => [DRAFT, ACTIVITY, EDITS, OTHER_LEAD].map((key) => tabDrafts.get(key) !== undefined);
    const AFTER = { 403: [false, true, true, true], 404: [false, false, false, true] } as const;
    beforeEach(() => {
      tabDrafts.set(DRAFT, JSON.stringify({ fields: { reason: REASON }, version: REVISION }));
      for (const key of [EDITS, OTHER_LEAD]) tabDrafts.set(key, "typed");
    });

    it("olderChanges_404_leavesForTheList_andDropsWhatWasTypedForThisLeadOnly", async () => {
      older = 404;
      await open();
      expect(kept()).toEqual([true, true, true, true]);
      await showOlder();
      expect(router.replace).toHaveBeenCalledTimes(1);
      expect([shown(), document.body.textContent?.includes("SV-E2EA-AA2N"), kept()]).toEqual([[], false, AFTER[404]]);
    });

    it("olderChanges_403_showsTheNotice_noLead_andDropsTheReasonOnly", async () => {
      older = 403;
      await open();
      await showOlder();
      expect(screen.getByText(en.Session.forbiddenNotice)).toBeTruthy();
      expect([shown(), document.body.textContent?.includes("SV-E2EA-AA2N"), kept()]).toEqual([[], false, AFTER[403]]);
      expect(router.replace).not.toHaveBeenCalled();
    });

    it("olderChanges_503_dropsNothing_andTheLeadStays", async () => {
      older = 503;
      await open();
      await showOlder();
      expect([shown().length, document.body.textContent?.includes("SV-E2EA-AA2N"), kept()]).toEqual([20, true, [true, true, true, true]]);
    });

    it.each([403, 404] as const)("olderChanges_a%sOnceThePageIsHidden_onlyDropsTheTypedText", async (status) => {
      older = "held";
      const show = await open();
      await showOlder();
      await show("hidden");
      await answerOlder(0, json(status));
      expect([kept(), router.replace.mock.calls.length, screen.queryByText(en.Session.forbiddenNotice)]).toEqual([AFTER[status], 0, null]);
    });

    it("olderChanges_rowsOnceThePageIsHidden_showNothingWhenItComesBack", async () => {
      older = "held";
      const show = await open();
      await showOlder();
      await show("hidden");
      await answerOlder(0, olderPage(27));
      await show("visible");
      await waitFor(() => expect(shown()).toEqual(span(46, 27)));
      expect([count()?.textContent, asked]).toEqual(["Showing the newest 20 of 45 changes.", [27]]);
    });

    it.each([
      ["rows", () => olderPage(27)],
      ["a403", () => json(403)],
      ["a404", () => json(404)],
    ] as const)("olderChanges_%sOfTheVisitBefore_changesNothing", async (_name, response) => {
      older = "held";
      const show = await open();
      await showOlder();
      await show("hidden");
      await show("visible");
      await waitFor(() => expect(shown()).toEqual(span(46, 27)));
      await answerOlder(0, response());
      expect([shown(), count()?.textContent, kept()]).toEqual([span(46, 27), "Showing the newest 20 of 45 changes.", [true, true, true, true]]);
      expect([router.replace.mock.calls.length, screen.queryByText(en.Session.forbiddenNotice)]).toEqual([0, null]);
    });

    it("olderChanges_sessionOver_isLeftToTheSessionScreens", async () => {
      older = 401;
      await open();
      await showOlder();
      expect(asked).toContain(27);
      expect(await screen.findByText(en.Session.unavailable.body)).toBeTruthy();
      expect(screen.queryByText(labels.olderFailed)).toBeNull();
      expect([router.replace.mock.calls.length, screen.queryByText(en.Session.forbiddenNotice)]).toEqual([0, null]);
    });
  });
});
