import { act, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { RequireSession, englishSessionTexts } from "@/features/auth/client";
import type { LeadActivity, LeadStatus } from "@/features/lead-shared";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

// The History of the lead page against a small server that keeps entries as the API does. Only the network, the router
// and two sections of other features are fakes: the session, the API client, the drafts and the page are the real ones.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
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
const LEAD = "01JE2EHEAD0000000000000004";
const APPOINTMENT = "01JE2EAPP00000000000000001";
const CHECKLIST = "01JE2ECHK00000000000000001";
const H = en.OwnerLeads.history;

/** Entry `no` of the lead: one a minute, the first is the owner's form. */
const entry = (no: number): LeadActivity => ({
  type: no === 1 ? "SUBMITTED" : "NOTE_ADDED",
  occurredAt: new Date(Date.UTC(2026, 11, 1, 0, no)).toISOString(),
  ...(no === 1 ? {} : { note: `note ${no}`, actorUserId: USER, actorName: "Anh Sale" }),
});
const entries = (count: number): LeadActivity[] => Array.from({ length: count }, (_, index) => entry(index + 1));

/** What the server holds and how it answers. */
const server = {
  status: "ON_HOLD" as LeadStatus,
  version: 3,
  /** Why the lead was closed; the API gives it with the lead and not in the entry that closed it. */
  closeReason: null as string | null,
  /** The call-back of the lead, which this person holds. */
  callBack: undefined as string | undefined,
  /** The History, oldest first. */
  history: [] as LeadActivity[],
  /** False: the API before sunvibe-server #167, with only the POST on the History path. */
  pages: true,
  /** What the survey block holds besides its lead. */
  survey: {} as object,
  /** The reads in order: "lead", "newest" page of the History, or "older than <number>". */
  reads: [] as string[],
  /** The status the reads of the lead get. */
  lead: 200,
  /** The status the reads of the survey block get. */
  surveyStatus: 200,
  /** Holds the reads of the survey block until it resolves. */
  surveyGate: null as Promise<void> | null,
  /** The status the next reads of the History get instead of a page. */
  refuse: null as number | null,
  /** The next older page is empty, as for a cursor that names no entry, and the read after it fails. */
  unknownCursor: false,
  /** The next older page holds an entry saved late among the old ones, and the read after it fails. */
  lateEntry: false,
  /** Holds the reads of the History until it resolves. */
  gate: null as Promise<void> | null,
  /** Holds the reads of the lead until it resolves. */
  leadGate: null as Promise<void> | null,
  /** Holds the answers of the status changes until it resolves. */
  statusGate: null as Promise<void> | null,
  /** "lost": the next note is saved and its answer lost; a code: it is refused with this 409. */
  nextNote: null as "lost" | "CONCURRENT_MODIFICATION" | "IDEMPOTENCY_KEY_REUSED" | null,
  /** The keys the notes came with, and the entry each one saved. */
  keys: [] as (string | null)[],
  saved: new Map<string, LeadActivity>(),
};
const PAGE = 50;

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const summary = () => ({
  id: LEAD,
  status: server.status,
  version: server.version,
  lastActivityAt: server.history.at(-1)?.occurredAt,
  ...(server.callBack !== undefined && { nextActionAt: server.callBack, assignedUserId: USER }),
});

/** Someone else's entry, or an earlier one of this person. */
const arrives = (note: string): LeadActivity => {
  const activity: LeadActivity = { ...entry(server.history.length + 1), type: "NOTE_ADDED", note, actorUserId: USER, actorName: "Anh Sale" };
  server.history.push(activity);
  return activity;
};

/** The note as the API keeps it: the same key gives the first entry back, with the lead as it is now. */
function saveNote(note: string, key: string | null): Response {
  const { nextNote } = server;
  server.nextNote = null;
  server.keys.push(key);
  if (nextNote !== null && nextNote !== "lost") return json(409, { code: nextNote, correlationId: "c-409" });
  const first = key === null ? undefined : server.saved.get(key);
  if (first === undefined && server.status === "REJECTED") return json(409, { code: "INVALID_STATE_TRANSITION" });
  const activity = first ?? arrives(note);
  if (key !== null) server.saved.set(key, activity);
  if (nextNote === "lost") throw new TypeError("the connection was lost");
  const answered = json(201, { activity, lead: summary() });
  if (first !== undefined) answered.headers.set("Idempotent-Replayed", "true");
  return answered;
}

/** One page: 50 entries older than the cursor, which is the number of the oldest entry given before. */
async function historyPage(cursor: string | null): Promise<Response> {
  const end = cursor === null ? server.history.length : Number(cursor) - 1;
  const start = Math.max(0, end - PAGE);
  server.reads.push(cursor === null ? "newest" : `older than ${cursor}`);
  if (server.unknownCursor && cursor !== null) {
    server.refuse = 503;
    return json(200, { items: [], totalElements: server.history.length, hasMore: false, nextCursor: null });
  }
  if (server.lateEntry && cursor !== null) {
    server.refuse = 503;
    const items = [...server.history.slice(start, end), { ...entry(end), note: "saved late" }].reverse();
    return json(200, { items, totalElements: server.history.length + 1, hasMore: false, nextCursor: null });
  }
  const answered =
    server.refuse !== null
      ? json(server.refuse, { code: "X", correlationId: "c-read" })
      : json(200, {
          items: server.history.slice(start, end).reverse(),
          totalElements: server.history.length,
          hasMore: start > 0,
          nextCursor: start > 0 ? String(start + 1) : null,
        });
  await server.gate;
  return answered;
}

async function answer(request: Request): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname.endsWith("/auth/session/refresh")) {
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: USER, fullName: "Anh Sale", roles: ["SALE"] } });
  }
  if (pathname.endsWith("/survey")) {
    await server.surveyGate;
    if (server.surveyStatus !== 200) return json(server.surveyStatus, { code: "X" });
  }
  if (pathname.endsWith("/survey")) return json(200, { leadId: LEAD, intentCycle: 1, appointments: [], resumptions: [], ...server.survey });
  if (pathname.includes(`/${APPOINTMENT}/`)) {
    // Both survey commands of these tests answer with their History row, as every survey command does.
    const type = pathname.endsWith("/checklists") ? "CHECKLIST_STARTED" : "SURVEY_CANCELLED";
    const historyEntry: LeadActivity = { ...entry(server.history.length + 1), type, note: undefined, referenceId: APPOINTMENT, referenceNo: 1 };
    server.history.push(historyEntry);
    return json(200, { lead: { status: server.status, version: server.version }, survey: null, historyEntry });
  }
  if (pathname.endsWith(`/survey-checklists/${CHECKLIST}/revisions`)) {
    // A revision answers with its History row and no lead.
    const historyEntry: LeadActivity = { ...entry(server.history.length + 1), type: "CHECKLIST_REVISION_STARTED", note: undefined, referenceId: "01JE2ECHK00000000000000002", referenceNo: 2 };
    server.history.push(historyEntry);
    return json(201, { historyEntry });
  }
  if (pathname.endsWith("/activities")) {
    if (request.method === "POST") {
      return saveNote(((await request.json()) as { note: string }).note, request.headers.get("Idempotency-Key"));
    }
    if (server.pages) return historyPage(searchParams.get("cursor"));
    return json(405, { code: "MALFORMED_REQUEST", message: "Request method 'GET' is not supported" });
  }
  if (pathname.endsWith("/status-changes")) {
    const { toStatus, reason, nextActionAt } = (await request.json()) as { toStatus: LeadStatus; reason?: string; nextActionAt?: string };
    server.callBack = nextActionAt ?? server.callBack;
    server.history.push({ ...entry(server.history.length + 1), type: "STATUS_CHANGED", note: undefined, fromStatus: server.status, toStatus });
    Object.assign(server, { status: toStatus, version: server.version + 1, closeReason: reason ?? null });
    await server.statusGate;
    return json(200, summary());
  }
  if (pathname.endsWith(`/owner-leads/${LEAD}`)) {
    server.reads.push("lead");
    await server.leadGate;
    if (server.lead !== 200) return json(server.lead, { code: "X" });
    return json(200, { ...summary(), requestCode: "SV-E2EA-AA2D", intent: "LONG_TERM_RENT", closeReason: server.closeReason, activities: server.history, duplicateCandidates: [] });
  }
  return json(200, { items: [] });
}

const page = (mode: "visible" | "hidden" = "visible") => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <RequireSession texts={englishSessionTexts}>
      <Activity mode={mode}>
        <LeadDetailView leadId={LEAD} />
      </Activity>
    </RequireSession>
  </NextIntlClientProvider>
);
async function openLead() {
  const drawn = render(page());
  await screen.findByText(H.title, { selector: "h2" });
  return drawn;
}

const card = () => screen.getByText(H.title, { selector: "h2" }).closest("section") as HTMLElement;
/** `[#, ACTIVITY]` of every row with a number, read from the DOM: role queries over a long table take seconds. */
const rows = (): string[][] =>
  [...card().querySelectorAll("tbody tr")]
    .map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent ?? ""))
    .filter((cells) => cells.length > 2)
    .map((cells) => [cells[0], cells[2]]);
const numbers = () => rows().map(([no]) => no);
const button = (name: string) => screen.getByText(name, { selector: "button" }) as HTMLButtonElement;
const press = (target: HTMLElement) => act(async () => void fireEvent.click(target));

/** Opens the new row and types `text` into it. */
async function typeEntry(text: string) {
  if (screen.queryByLabelText(H.add) !== null) await press(screen.getByLabelText(H.add));
  fireEvent.change(screen.getByLabelText(H.activityLabel), { target: { value: text } });
}
const save = () => press(button(H.save));

beforeAll(() => {
  // jsdom lays nothing out: it has no scrollIntoView.
  Element.prototype.scrollIntoView = () => undefined;
  // It has the dialog element but not its methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  Object.assign(server, {
    status: "ON_HOLD",
    version: 3,
    closeReason: null,
    callBack: undefined,
    history: entries(3),
    pages: true,
    survey: {},
    reads: [],
    lead: 200,
    surveyStatus: 200,
    surveyGate: null,
    refuse: null,
    unknownCursor: false,
    lateEntry: false,
    gate: null,
    leadGate: null,
    statusGate: null,
    nextNote: null,
    keys: [],
    saved: new Map(),
  });
  router.replace.mockClear();
  tabDrafts.resetFor(null);
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Pins of the page before the paged read: true with it too, and against a server that has no such read.
describe.each([
  ["the paged read", true],
  ["no paged read", false],
])("LeadHistory, the row of a survey command, a server with %s", { timeout: 40_000 }, (_name, pages) => {
  beforeEach(() => {
    server.pages = pages;
  });

  it("shows the row of a started checklist at once, without another read", async () => {
    server.survey = { checklistStart: { allowed: true, visitAppointmentId: APPOINTMENT, intakeDeclarationRequired: false } };
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    const reads = server.reads.length;
    await press(await screen.findByText(/^Start checklist/, { selector: "button" }));
    await waitFor(() => expect(rows().at(-1)).toEqual(["4", "Checklist #1 started"]));
    expect(server.reads).toHaveLength(reads);
  });

  it("shows the row of a cancelled survey at once, without another read", async () => {
    server.survey = { appointments: [{ id: APPOINTMENT, appointmentNo: 1, status: "SCHEDULED", version: 1, startAt: "2099-01-01T03:00:00Z", endAt: "2099-01-01T04:00:00Z" }] };
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    const reads = server.reads.length;
    await press(await screen.findByText(en.OwnerLeads.survey.actions.cancel, { selector: "button" }));
    const reason = screen.getByLabelText(new RegExp(`^${en.OwnerLeads.survey.cancelDialog.reason}`), { selector: "select" }) as HTMLSelectElement;
    fireEvent.change(reason, { target: { value: reason.options[1].value } });
    await press(button(en.OwnerLeads.survey.form.save));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows().at(-1)?.[0]).toBe("4");
    expect(server.reads).toHaveLength(reads);
  });

  it("shows the row of a started revision at once, without another read", async () => {
    const returned = { id: APPOINTMENT, appointmentNo: 1, status: "COMPLETED", version: 1, startAt: "2026-12-01T03:00:00Z", endAt: "2026-12-01T04:00:00Z", checklists: [{ id: CHECKLIST, checklistNo: 1 }] };
    server.survey = { appointments: [returned], revisionStart: { allowed: true, checklistId: CHECKLIST, intakeRequired: false, blockedBy: null } };
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    const reads = server.reads.length;
    await press(await screen.findByText("Start revision #2", { selector: "button" }));
    await waitFor(() => expect(rows().at(-1)).toEqual(["4", "Revision #2 started"]));
    expect(server.reads).toHaveLength(reads);
  });
});

// Pins of the page as it was before the paged read: they stay true against a server that has no such read.
describe("LeadHistory, a server without the paged read", { timeout: 40_000 }, () => {
  beforeEach(() => {
    server.pages = false;
  });

  it("shows every entry the lead carries, oldest first and numbered from 1", async () => {
    server.history = entries(60);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(60));
    expect(rows()[0]).toEqual(["1", en.OwnerLeads.activity.SUBMITTED]);
    expect(rows()[59]).toEqual(["60", "note 60"]);
    expect(screen.queryByText("Show older entries")).toBeNull();
  });

  it("adds a saved note as the last row, without reading the lead again", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("called the owner");
    expect(numbers()).toEqual(["1", "2", "3", "4"]);
    await save();
    await screen.findByText(H.saved);
    expect(rows().at(-1)).toEqual(["4", "called the owner"]);
    expect(server.reads.filter((read) => read === "lead")).toHaveLength(1);
  });

  it("shows the row of a status change after the reload it makes", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await screen.findByText(H.saved);
    expect(rows().at(-1)).toEqual(["4", en.OwnerLeads.activity.STATUS_CHANGED]);
    expect(server.reads.filter((read) => read === "lead")).toHaveLength(2);
  });

  it("says that a lead has no history yet", async () => {
    server.history = [];
    await openLead();
    expect(await screen.findByText(H.empty)).toBeTruthy();
    expect(rows()).toEqual([]);
  });

  it("offers no new entry on a closed lead", async () => {
    server.status = "REJECTED";
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(screen.queryByLabelText(H.add)).toBeNull();
    expect(card().querySelectorAll("thead th")).toHaveLength(5);
  });
});

/** Entry `no`: the change that closed the lead by hand, without its reason, as the API gives it. */
const closedByHand = (no: number, toStatus: LeadStatus): LeadActivity => ({
  ...entry(no),
  type: "STATUS_CHANGED",
  note: null,
  fromStatus: "ON_HOLD",
  toStatus,
});

describe.each([
  ["the paged read", true],
  ["no paged read", false],
])("LeadHistory, the reason of a lead closed by hand (SV-007), a server with %s", { timeout: 40_000 }, (_name, pages) => {
  beforeEach(() => {
    server.pages = pages;
  });

  it("stands in the row that closed the lead, right after closing and after a reload", async () => {
    const { unmount } = await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("The owner sold the house");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "REJECTED" } });
    await save();
    await press(await screen.findByText(en.OwnerLeads.statusDialog.confirm, { selector: "button" }));
    await waitFor(() => expect(rows().at(-1)).toEqual(["4", "The owner sold the house"]));

    unmount();
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows().at(-1)).toEqual(["4", "The owner sold the house"]);
    // The banner of the lead says it too, as before.
    expect(screen.getAllByText("The owner sold the house")).toHaveLength(2);
  });

  it("stays out of the row of a survey that closed the lead", async () => {
    server.history.push({ ...entry(4), type: "CHECKLIST_REVIEWED", note: null, fromStatus: "SURVEY_SCHEDULED", toStatus: "REJECTED", referenceId: "C1", referenceNo: 1, referenceDetail: "FAILED:OUT_OF_SCOPE" });
    Object.assign(server, { status: "REJECTED", closeReason: "Survey failed: out of scope (checklist #1)" });
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows().at(-1)).toEqual(["4", "Checklist #1 reviewed: Failed"]);
    expect(card().textContent).not.toContain("Survey failed");
  });
});

const line = (text: string) => screen.queryByText(text);
const newestOf = (shown: number, total: number) => `Showing the newest ${shown} of ${total} entries.`;
const allOf = (total: number) => `All ${total} entries are shown.`;
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => String(from + index));
/** The reads of the History only. */
const historyReads = () => server.reads.filter((read) => read !== "lead");
const showOlder = () => press(button(H.older));
/** Holds the reads of the History; the returned call lets them answer. */
function hold(): () => Promise<void> {
  let open = (): void => undefined;
  server.gate = new Promise<void>((resolve) => (open = resolve));
  return () =>
    act(async () => {
      server.gate = null;
      open();
    });
}

describe("LeadHistory in pages (SV-055)", { timeout: 60_000 }, () => {
  it("opens with the newest 50 entries, oldest first, under their numbers in the whole History", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    expect(numbers()).toEqual(upTo(71, 120));
    expect(rows()[49]).toEqual(["120", "note 120"]);
    expect(line(newestOf(50, 120))).toBeTruthy();
    expect(historyReads()).toEqual(["newest"]);
  });

  it("shows 120 entries in three steps, none twice and none missing", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    await showOlder();
    await waitFor(() => expect(numbers()).toEqual(upTo(21, 120)));
    expect(line(newestOf(100, 120))).toBeTruthy();
    await showOlder();
    await waitFor(() => expect(numbers()).toEqual(upTo(1, 120)));
    expect(rows().slice(1).map(([, text]) => text)).toEqual(upTo(2, 120).map((no) => `note ${no}`));
    expect(line(allOf(120))).toBeTruthy();
    expect(line(H.older)).toBeNull();
    expect(historyReads()).toEqual(["newest", "older than 71", "older than 21"]);
  });

  it("shows the reason of a closed lead on no other row while its own row is on an older page (SV-007)", async () => {
    const later = (no: number): LeadActivity => ({ ...entry(no), type: "INVENTORY_INTAKE_SUSPENDED", note: null });
    // Closing a lead with a survey scheduled names the cancelled appointment too: the reason stands alone, as a note does.
    const closing = { ...closedByHand(2, "WITHDRAWN"), referenceId: APPOINTMENT, referenceNo: 1 };
    server.history = [entry(1), closing, ...Array.from({ length: 50 }, (_, index) => later(index + 3))];
    Object.assign(server, { status: "WITHDRAWN", closeReason: "The owner changed their mind" });
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    expect(card().textContent).not.toContain("The owner changed their mind");
    await showOlder();
    await waitFor(() => expect(rows()).toHaveLength(52));
    expect(rows().filter(([, activity]) => activity === "The owner changed their mind")).toEqual([["2", "The owner changed their mind"]]);
  });

  it("says nothing about older entries when the first page holds them all", async () => {
    await openLead();
    await waitFor(() => expect(numbers()).toEqual(["1", "2", "3"]));
    expect(line(H.older)).toBeNull();
    expect(line(allOf(3))).toBeNull();
  });

  it("keeps the focus on the button while older entries load, asks once for a double click, and leaves it on the count at the end", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    const older = button(H.older);
    older.focus();
    const release = hold();
    await press(older);
    await press(older);
    expect(older.textContent).toBe(H.olderLoading);
    // A disabled button would lose the focus.
    expect(older.disabled).toBe(false);
    expect(older.getAttribute("aria-disabled")).toBe("true");
    await release();
    await waitFor(() => expect(rows()).toHaveLength(100));
    expect(historyReads()).toEqual(["newest", "older than 71"]);
    runPendingEffects();
    expect(document.activeElement).toBe(button(H.older));

    await showOlder();
    await waitFor(() => expect(rows()).toHaveLength(120));
    await waitFor(() => expect(document.activeElement?.textContent).toBe(allOf(120)));
  });

  it("leaves the focus where the person put it while the last older entries loaded", async () => {
    server.history = entries(60);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    button(H.older).focus();
    const release = hold();
    await showOlder();
    await typeEntry("");
    const activity = screen.getByLabelText(H.activityLabel);
    activity.focus();
    await release();
    await waitFor(() => expect(numbers()).toEqual(upTo(1, 61)));
    runPendingEffects();
    expect(document.activeElement).toBe(activity);
  });

  it("holds the person's own note once when it is saved between two pages", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    await typeEntry("called the owner");
    expect(numbers().at(-1)).toBe("121");
    await save();
    await screen.findByText(H.saved);
    expect(rows().at(-1)).toEqual(["121", "called the owner"]);
    await showOlder();
    await showOlder();
    await waitFor(() => expect(numbers()).toEqual(upTo(1, 121)));
    // Nothing is missing, so the newest page is not read again.
    expect(historyReads()).toEqual(["newest", "older than 71", "older than 21"]);
  });

  it("brings in an entry someone else added between two pages", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    arrives("the leader called too");
    await showOlder();
    await waitFor(() => expect(numbers()).toEqual(upTo(21, 121)));
    expect(rows().at(-1)).toEqual(["121", "the leader called too"]);
    expect(historyReads()).toEqual(["newest", "older than 71", "newest"]);
  });

  it("shows the row of a status change after its reload and keeps the older entries on the page", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    await showOlder();
    await waitFor(() => expect(rows()).toHaveLength(100));
    await typeEntry("");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await screen.findByText(H.saved);
    expect(numbers()).toEqual(upTo(21, 121));
    expect(rows().at(-1)).toEqual(["121", en.OwnerLeads.activity.STATUS_CHANGED]);
  });

  it("adds a saved note as the last row, without reading the lead or the History again", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("called the owner");
    expect(numbers()).toEqual(["1", "2", "3", "4"]);
    await save();
    await screen.findByText(H.saved);
    expect(rows().at(-1)).toEqual(["4", "called the owner"]);
    expect(server.reads.filter((read) => read === "lead")).toHaveLength(1);
    expect(historyReads()).toEqual(["newest"]);
  });

  it("shows the row of a status change after the one reload it makes", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await screen.findByText(H.saved);
    expect(rows().at(-1)).toEqual(["4", en.OwnerLeads.activity.STATUS_CHANGED]);
    expect(server.reads.filter((read) => read === "lead")).toHaveLength(2);
    expect(historyReads()).toEqual(["newest", "newest"]);
  });

  it("offers no new entry on a closed lead", async () => {
    server.status = "REJECTED";
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(screen.queryByLabelText(H.add)).toBeNull();
    expect(card().querySelectorAll("thead th")).toHaveLength(5);
  });

  it("says that it loads, and already takes a new entry, whose number is not known yet", async () => {
    const release = hold();
    await openLead();
    expect(screen.getByText(H.loading).closest('[role="status"]')).toBeTruthy();
    expect(line(H.empty)).toBeNull();
    await typeEntry("typed early");
    expect(numbers()).toEqual(["—"]);
    await release();
    await waitFor(() => expect(numbers()).toEqual(["1", "2", "3", "4"]));
    expect(line(H.loading)).toBeNull();
    expect((screen.getByLabelText(H.activityLabel) as HTMLInputElement).value).toBe("typed early");
  });

  it("says that a lead has no history yet", async () => {
    server.history = [];
    await openLead();
    expect(await screen.findByText(H.empty)).toBeTruthy();
  });

  it("offers a retry when the first page fails; the lead stays on the page", async () => {
    server.refuse = 503;
    await openLead();
    const alert = (await screen.findByText(H.loadFailed)).closest('[role="alert"]');
    expect(alert?.textContent).toContain("c-read");
    expect(screen.getByRole("heading", { level: 1, name: "SV-E2EA-AA2D" })).toBeTruthy();
    expect(line(H.empty)).toBeNull();
    server.refuse = null;
    await press(button(en.OwnerLeads.errors.retry));
    await waitFor(() => expect(numbers()).toEqual(["1", "2", "3"]));
    expect(line(H.loadFailed)).toBeNull();
  });

  it("keeps the focus on the retry while it runs and after a second failure, then hands it to the title", async () => {
    server.refuse = 503;
    await openLead();
    await screen.findByText(H.loadFailed);
    const retry = button(en.OwnerLeads.errors.retry);
    retry.focus();
    const release = hold();
    await press(retry);
    await press(retry);
    expect(retry.disabled).toBe(false);
    expect(retry.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(retry);
    await release();
    await waitFor(() => expect(retry.getAttribute("aria-busy")).toBeNull());
    expect(historyReads()).toEqual(["newest", "newest"]);
    runPendingEffects();
    expect(document.activeElement).toBe(retry);
    server.refuse = null;
    await press(retry);
    await waitFor(() => expect(numbers()).toEqual(["1", "2", "3"]));
    await waitFor(() => expect(document.activeElement?.textContent).toBe(H.title));
  });

  it("reads the History too when the page itself is tried again", async () => {
    server.refuse = 503;
    server.lead = 503;
    render(page());
    await screen.findByText(en.OwnerLeads.errors.loadFailed);
    Object.assign(server, { refuse: null, lead: 200 });
    await press(button(en.OwnerLeads.errors.retry));
    await waitFor(() => expect(numbers()).toEqual(["1", "2", "3"]));
  });

  it("saves a note while the History could not be read, and then reads it again", async () => {
    server.refuse = 503;
    await openLead();
    await screen.findByText(H.loadFailed);
    server.refuse = null;
    await typeEntry("called anyway");
    await save();
    await waitFor(() => expect(rows().at(-1)).toEqual(["4", "called anyway"]));
    expect(line(H.saved)).toBeTruthy();
    expect(line(H.loadFailed)).toBeNull();
  });

  it("keeps the entries and the button when older ones fail to load; the next press tries again", async () => {
    server.history = entries(60);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.refuse = 503;
    button(H.older).focus();
    await showOlder();
    expect((await screen.findByText(H.olderFailed)).closest('[role="alert"]')?.textContent).toContain("c-read");
    expect(rows()).toHaveLength(50);
    runPendingEffects();
    expect(document.activeElement).toBe(button(H.older));
    server.refuse = null;
    await showOlder();
    await waitFor(() => expect(numbers()).toEqual(upTo(1, 60)));
    expect(line(H.olderFailed)).toBeNull();
  });

  it("keeps the entries and says so when the read after a command fails", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    server.refuse = 503;
    await save();
    expect(await screen.findByText(H.refreshFailed)).toBeTruthy();
    expect(numbers().slice(0, 3)).toEqual(["1", "2", "3"]);
    server.refuse = null;
    await press(button(en.OwnerLeads.errors.retry));
    await waitFor(() => expect(rows().at(-1)).toEqual(["4", en.OwnerLeads.activity.STATUS_CHANGED]));
    expect(line(H.refreshFailed)).toBeNull();
  });

  it("leaves for the list when the lead is gone for this person while older entries load", async () => {
    server.history = entries(60);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.refuse = 404;
    await showOlder();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/workspace/owner-leads"));
    expect(document.body.textContent).not.toContain("note 60");
  });

  it("shows the forbidden notice instead of the lead when a page answers 403", async () => {
    server.history = entries(60);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.refuse = 403;
    await showOlder();
    await waitFor(() => expect(screen.queryByText(H.title, { selector: "h2" })).toBeNull());
    expect(document.body.textContent).not.toContain("note 60");
  });

  it("keeps the forbidden notice when the answer of the lead arrives after a 403 of its History", async () => {
    let answerLead = (): void => undefined;
    server.leadGate = new Promise<void>((resolve) => (answerLead = resolve));
    server.refuse = 403;
    render(page());
    await screen.findByText(en.Session.forbiddenNotice);
    await act(async () => answerLead());
    // The answer of the lead has been handled once nothing more is on its way.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(line(en.Session.forbiddenNotice)).toBeTruthy();
    expect(document.body.textContent).not.toContain("SV-E2EA-AA2D");
  });

  it.each([503, 200])("keeps the forbidden notice when a command answers after a 403 of the lead and its read gets a %s", async (late) => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    const changeTo = async (status: LeadStatus) => {
      await typeEntry("");
      fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: status } });
      await save();
      await waitFor(() => expect(server.status).toBe(status));
    };
    // The read after the first change fails: the lead stays, with a retry above it.
    server.lead = 503;
    await changeTo("CONTACTED");
    await screen.findByText(en.OwnerLeads.errors.loadFailed);
    let answerStatus = (): void => undefined;
    server.statusGate = new Promise<void>((resolve) => (answerStatus = resolve));
    await changeTo("ON_HOLD");
    server.lead = 403;
    await press(button(en.OwnerLeads.errors.retry));
    await screen.findByText(en.Session.forbiddenNotice);
    // The change was allowed a moment earlier, and reads the lead once more.
    Object.assign(server, { lead: late, reads: [] });
    await act(async () => answerStatus());
    await waitFor(() => expect(server.reads).toContain("lead"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(line(en.Session.forbiddenNotice)).toBeTruthy();
    expect(document.body.textContent).not.toContain("SV-E2EA-AA2D");
  });

  const REQUALIFY = { userId: USER, leadId: LEAD, form: "surveyRequalify" } as const;

  it("forgets the requalification reason when the 403 of the History comes before the one of the lead (SV-158)", async () => {
    let answerLead = (): void => undefined;
    server.leadGate = new Promise<void>((resolve) => (answerLead = resolve));
    Object.assign(server, { refuse: 403, lead: 403 });
    tabDrafts.set(REQUALIFY, "typed");
    render(page());
    await screen.findByText(en.Session.forbiddenNotice);
    await act(async () => answerLead());
    // The answer of the lead has been handled once nothing more is on its way.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(line(en.Session.forbiddenNotice)).toBeTruthy();
    expect(tabDrafts.get(REQUALIFY)).toBeUndefined();
  });

  const NOTE = { userId: USER, leadId: LEAD, form: "assignNote" } as const;
  const OTHER_LEAD = { ...NOTE, leadId: "L-other" } as const;
  /** The drafts still in the memory of the tab. */
  const typed = () => [REQUALIFY, NOTE, OTHER_LEAD].filter((key) => tabDrafts.get(key) !== undefined);
  const typeEverywhere = () => [REQUALIFY, NOTE, OTHER_LEAD].forEach((key) => tabDrafts.set(key, "typed"));
  /** The answers let go have been handled once nothing more is on its way. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  describe.each([
    [404, [OTHER_LEAD]],
    [403, [NOTE, OTHER_LEAD]],
  ])("a %i that arrives while the page is hidden drops the text typed (SV-158)", (status, kept) => {
    it.each([
      ["the lead", { lead: status }, "leadGate"],
      ["the survey block", { surveyStatus: status }, "surveyGate"],
      ["the History", { refuse: status }, "gate"],
    ] as const)("of %s", async (_name, refused, gate) => {
      let letGo = (): void => undefined;
      Object.assign(server, { ...refused, [gate]: new Promise<void>((resolve) => (letGo = resolve)) });
      const { rerender } = render(page());
      await settle();
      typeEverywhere();
      await act(async () => rerender(page("hidden")));
      await act(async () => letGo());
      await settle();
      expect(typed()).toEqual(kept);
      expect(router.replace).not.toHaveBeenCalled();
    });

    it("of an older page of the History", async () => {
      server.history = entries(60);
      const { rerender } = await openLead();
      await waitFor(() => expect(rows()).toHaveLength(50));
      server.refuse = status;
      const release = hold();
      await showOlder();
      typeEverywhere();
      await act(async () => rerender(page("hidden")));
      await release();
      await settle();
      expect(typed()).toEqual(kept);
      expect(router.replace).not.toHaveBeenCalled();
    });
  });

  it("drops the text typed for the lead when a 404 of the History follows a 403 of the lead, and keeps the notice (SV-158)", async () => {
    Object.assign(server, { lead: 403, refuse: 404 });
    const release = hold();
    render(page());
    await screen.findByText(en.Session.forbiddenNotice);
    typeEverywhere();
    await release();
    await settle();
    expect(typed()).toEqual([OTHER_LEAD]);
    expect(line(en.Session.forbiddenNotice)).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("shows no forbidden notice when a 403 of the History follows the 404 that left for the list", async () => {
    Object.assign(server, { lead: 404, refuse: 403 });
    const release = hold();
    render(page());
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    await release();
    await settle();
    expect(line(en.Session.forbiddenNotice)).toBeNull();
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the lead", { lead: 403 }, "leadGate"],
    ["the survey block", { surveyStatus: 403 }, "surveyGate"],
  ] as const)("drops the reasons typed for other leads when a 403 of %s follows the 404 that left for the list", async (_name, refused, gate) => {
    const otherReason = { ...REQUALIFY, leadId: "L-other" };
    let letGo = (): void => undefined;
    Object.assign(server, { refuse: 404, ...refused, [gate]: new Promise<void>((resolve) => (letGo = resolve)) });
    tabDrafts.set(otherReason, "typed");
    render(page());
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(tabDrafts.get(otherReason)).toBe("typed");
    await act(async () => letGo());
    await settle();
    expect(tabDrafts.get(otherReason)).toBeUndefined();
    expect(line(en.Session.forbiddenNotice)).toBeNull();
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it("keeps the text typed when the page is shown again and reads the lead before an old refusal arrives", async () => {
    server.history = entries(60);
    const { rerender } = await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.refuse = 404;
    const release = hold();
    await showOlder();
    await act(async () => rerender(page("hidden")));
    Object.assign(server, { refuse: null, gate: null });
    await act(async () => rerender(page("visible")));
    await waitFor(() => expect(rows()).toHaveLength(50));
    typeEverywhere();
    await release();
    await settle();
    // Not the requalification: the Survey section drops that one itself, as this survey allows none.
    expect(typed()).toEqual(expect.arrayContaining([NOTE, OTHER_LEAD]));
    expect(router.replace).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(50);
  });

  it("keeps the text typed after coming back when an old refusal arrives while the page is hidden once more", async () => {
    server.history = entries(60);
    const { rerender } = await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.refuse = 404;
    const release = hold();
    await showOlder();
    await act(async () => rerender(page("hidden")));
    Object.assign(server, { refuse: null, gate: null });
    await act(async () => rerender(page("visible")));
    await waitFor(() => expect(rows()).toHaveLength(50));
    typeEverywhere();
    await act(async () => rerender(page("hidden")));
    await release();
    await settle();
    expect(typed()).toEqual([REQUALIFY, NOTE, OTHER_LEAD]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("keeps the text typed when a newer read and then an older refusal arrive while the page is hidden", async () => {
    server.refuse = 403;
    const releaseOlder = hold();
    const { rerender } = await openLead();
    server.refuse = null;
    const releaseNewer = hold();
    await typeEntry("saved early");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.history.save })));
    await settle();
    typeEverywhere();
    await act(async () => rerender(page("hidden")));
    await releaseNewer();
    await settle();
    await releaseOlder();
    await settle();
    expect(typed()).toEqual([REQUALIFY, NOTE, OTHER_LEAD]);
  });

  it("keeps the text typed when a refusal arrives while the page is hidden after a newer read has succeeded", async () => {
    server.refuse = 403;
    const release = hold();
    const { rerender } = await openLead();
    Object.assign(server, { refuse: null, gate: null });
    await typeEntry("saved early");
    await save();
    await waitFor(() => expect(rows()).toHaveLength(4));
    typeEverywhere();
    await act(async () => rerender(page("hidden")));
    await release();
    await settle();
    expect(typed()).toEqual([REQUALIFY, NOTE, OTHER_LEAD]);
  });

  it.each([503, 200])("keeps the text typed when a %i arrives while the page is hidden", async (status) => {
    Object.assign(server, { lead: status, surveyStatus: status, refuse: status === 200 ? null : status });
    let answerLead = (): void => undefined;
    server.leadGate = new Promise<void>((resolve) => (answerLead = resolve));
    const release = hold();
    const { rerender } = render(page());
    await settle();
    typeEverywhere();
    await act(async () => rerender(page("hidden")));
    await act(async () => answerLead());
    await release();
    await settle();
    expect(typed()).toEqual([REQUALIFY, NOTE, OTHER_LEAD]);
  });

  it("reads the newest page once when React runs the effects twice (every read writes an access-log row)", async () => {
    render(<StrictMode>{page()}</StrictMode>);
    await waitFor(() => expect(numbers()).toEqual(["1", "2", "3"]));
    expect(historyReads()).toEqual(["newest"]);
  });

  it("shows a note saved while the first page still loads", async () => {
    const release = hold();
    await openLead();
    await typeEntry("saved early");
    await save();
    expect(line(H.saved)).toBeTruthy();
    // The first read was asked before the note: its answer does not hold it and is dropped.
    expect(historyReads()).toEqual(["newest", "newest"]);
    await release();
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows().at(-1)).toEqual(["4", "saved early"]);
  });

  it("drops an older page that arrives after the History started again from the newest entries", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    const release = hold();
    await showOlder();
    // Only that read is held: the status change below reads the newest page, which more than a page of entries moved.
    server.gate = null;
    for (let no = 1; no <= 60; no += 1) arrives(`busy ${no}`);
    await typeEntry("");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await screen.findByText(H.saved);
    expect(numbers()).toEqual(upTo(132, 181));
    await release();
    expect(numbers()).toEqual(upTo(132, 181));
    await showOlder();
    await waitFor(() => expect(numbers()).toEqual(upTo(82, 181)));
  });

  it("does not say that all entries are shown when the server no longer knows where the older ones start", async () => {
    server.history = entries(120);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.unknownCursor = true;
    await showOlder();
    await waitFor(() => expect(line(H.refreshFailed)).toBeTruthy());
    expect(line(allOf(120))).toBeNull();
    expect(line(newestOf(50, 120))).toBeTruthy();
  });

  it("numbers the rows from 1 when an entry saved late makes the oldest page longer and the next read fails", async () => {
    server.history = entries(60);
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.lateEntry = true;
    await showOlder();
    await waitFor(() => expect(line(H.refreshFailed)).toBeTruthy());
    expect(numbers()).toEqual(upTo(1, 61));
  });

  it("keeps a run of checklist saves open when older entries make it longer", async () => {
    const saved = (no: number): LeadActivity => ({ ...entry(no), type: "CHECKLIST_SAVED", note: undefined, referenceId: "C1", referenceNo: 1, referenceDetail: "TERMS" });
    server.history = [...entries(5), ...Array.from({ length: 50 }, (_, index) => saved(index + 6)), entry(56), entry(57)];
    await openLead();
    await waitFor(() => expect(rows().at(-1)?.[0]).toBe("57"));
    await press(screen.getByText(/^Show /, { selector: "tbody button" }));
    expect(rows()).toHaveLength(1 + 48 + 2);
    await showOlder();
    await waitFor(() => expect(rows()).toHaveLength(5 + 1 + 50 + 2));
  });

  it("forgets the entries when the page is hidden and reads them once more when it shows again (BR-1)", async () => {
    server.history = entries(60);
    const { rerender } = await openLead();
    await waitFor(() => expect(rows()).toHaveLength(50));
    const release = hold();
    await showOlder();
    await act(async () => rerender(page("hidden")));
    expect(document.body.textContent).not.toContain("note 60");
    await release();
    expect(document.body.textContent).not.toContain("note 5");
    // Shown again, the lead is there before its History: nothing of the last visit fills the gap.
    const releaseAgain = hold();
    await act(async () => rerender(page("visible")));
    await screen.findByText(H.loading);
    expect(rows()).toEqual([]);
    await releaseAgain();
    await waitFor(() => expect(numbers()).toEqual(upTo(11, 60)));
    expect(historyReads()).toEqual(["newest", "older than 11", "newest"]);
  });
});

describe("LeadHistory, a note sent again (SV-245)", { timeout: 60_000 }, () => {
  it("makes one note of a lost answer and the next Save", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("called, no answer");
    server.nextNote = "lost";
    await save();
    expect(await screen.findByText(en.OwnerLeads.errors.generic)).toBeTruthy();
    expect((screen.getByLabelText(H.activityLabel) as HTMLInputElement).value).toBe("called, no answer");
    await save();
    await screen.findByText(H.saved);
    expect(server.history.filter(({ note }) => note === "called, no answer")).toHaveLength(1);
    expect(rows().slice(2)).toEqual([["3", "note 3"], ["4", "called, no answer"]]);
    expect(server.keys).toHaveLength(2);
    expect(server.keys[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(server.keys[1]).toBe(server.keys[0]);
  });

  it("still makes one note when the page was left and opened again before the next Save", async () => {
    const { unmount } = await openLead();
    await typeEntry("called, no answer");
    server.nextNote = "lost";
    await save();
    await screen.findByText(en.OwnerLeads.errors.generic);
    unmount();
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(5));
    await save();
    await screen.findByText(H.saved);
    expect(server.history).toHaveLength(4);
    expect(numbers()).toEqual(["1", "2", "3", "4"]);
  });

  it("sends the next note under a new key, with the same text too", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    for (const count of [4, 5]) {
      await typeEntry("called, no answer");
      await save();
      await waitFor(() => expect(rows()).toHaveLength(count));
    }
    expect(new Set(server.keys).size).toBe(2);
    expect(server.history).toHaveLength(5);
  });

  /** The first sending is saved and its answer lost. */
  const loseAnswer = async (text: string) => {
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry(text);
    server.nextNote = "lost";
    await save();
    await screen.findByText(en.OwnerLeads.errors.generic);
  };
  const keyHeld = () => tabDrafts.get({ userId: USER, leadId: LEAD, form: "noteKey" });

  it.each([
    ["erased", ""],
    ["typed over", "something else"],
  ])("saves a second note when the text was %s after the lost answer and typed again", async (_name, between) => {
    await openLead();
    await loseAnswer("called, no answer");
    await typeEntry(between);
    // Nothing of the note stays behind with its key.
    expect(keyHeld()).toBeUndefined();
    await typeEntry("called, no answer");
    await save();
    await screen.findByText(H.saved);
    expect(server.keys[1]).not.toBe(server.keys[0]);
    expect(server.history.filter(({ note }) => note === "called, no answer")).toHaveLength(2);
  });

  it("keeps the key when only blanks around the text change: the server gets the same note", async () => {
    await openLead();
    await loseAnswer("called, no answer");
    await typeEntry("called, no answer ");
    await save();
    await screen.findByText(H.saved);
    expect(server.keys[1]).toBe(server.keys[0]);
    expect(server.history).toHaveLength(4);
  });

  it("saves a second note when the text went out with a status change after the lost answer", async () => {
    await openLead();
    await loseAnswer("called, no answer");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await screen.findByText(H.saved);
    expect(keyHeld()).toBeUndefined();
    await typeEntry("called, no answer");
    await save();
    await waitFor(() => expect(server.keys).toHaveLength(2));
    expect(server.keys[1]).not.toBe(server.keys[0]);
  });

  it("keeps the key of a newer note when the status change sent before it answers late", async () => {
    const { unmount } = await openLead();
    await loseAnswer("called, no answer");
    let answerStatus = (): void => undefined;
    server.statusGate = new Promise<void>((resolve) => (answerStatus = resolve));
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await waitFor(() => expect(server.status).toBe("CONTACTED"));
    unmount();
    await openLead();
    // Three entries, the note, the status change, and the new row, open with its text.
    await waitFor(() => expect(rows()).toHaveLength(6));
    await typeEntry("called again");
    server.nextNote = "lost";
    await save();
    await screen.findByText(en.OwnerLeads.errors.generic);
    const newer = keyHeld();
    expect(newer).toContain("called again");
    server.reads = [];
    await act(async () => answerStatus());
    // The page that was left reads the lead before it looks at the key.
    await waitFor(() => expect(server.reads).toContain("lead"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(keyHeld()).toBe(newer);
  });

  it("forgets the key with a text that is discarded on a closed lead", async () => {
    const { unmount } = await openLead();
    await loseAnswer("called, no answer");
    unmount();
    server.status = "REJECTED";
    await openLead();
    expect(keyHeld()).toBeDefined();
    await press(await screen.findByText(H.discardDraft, { selector: "button" }));
    expect(keyHeld()).toBeUndefined();
  });

  it("reads the History once when the retry finds the note saved", async () => {
    server.refuse = 503;
    await openLead();
    await screen.findByText(H.loadFailed);
    await typeEntry("called, no answer");
    server.nextNote = "lost";
    await save();
    await screen.findByText(en.OwnerLeads.errors.generic);
    Object.assign(server, { refuse: null, reads: [] });
    await save();
    await screen.findByText(H.saved);
    expect(rows().at(-1)).toEqual(["4", "called, no answer"]);
    expect(historyReads()).toEqual(["newest"]);
  });

  it("shows what happened to the lead since when the retry finds the note saved", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("called, no answer");
    server.nextNote = "lost";
    await save();
    await screen.findByText(en.OwnerLeads.errors.generic);
    server.history.push({ ...entry(5), type: "STATUS_CHANGED", note: "too expensive", fromStatus: "ON_HOLD", toStatus: "REJECTED" });
    Object.assign(server, { status: "REJECTED", version: 4 });
    await save();
    await waitFor(() => expect(rows().slice(3)).toEqual([["4", "called, no answer"], ["5", "too expensive"]]));
    expect(line(H.saved)).toBeTruthy();
    expect(line(H.keptDraft)).toBeNull();
    expect(screen.queryByLabelText(H.add)).toBeNull();
  });

  it("says that the first sending is still being saved, and keeps the text and the key", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("called, no answer");
    server.nextNote = "CONCURRENT_MODIFICATION";
    await save();
    expect(await screen.findByText(en.OwnerLeads.errors.noteStillSaving)).toBeTruthy();
    expect(line(en.OwnerLeads.errors.concurrent)).toBeNull();
    await save();
    await screen.findByText(H.saved);
    expect(server.keys[1]).toBe(server.keys[0]);
  });

  it("sends a refused key's note under a new one", async () => {
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await typeEntry("called, no answer");
    server.nextNote = "IDEMPOTENCY_KEY_REUSED";
    await save();
    expect(await screen.findByText(en.OwnerLeads.errors.generic)).toBeTruthy();
    await save();
    await screen.findByText(H.saved);
    expect(server.keys[1]).not.toBe(server.keys[0]);
    expect(server.history).toHaveLength(4);
  });
});

describe("LeadHistory, the call-back (acquisition-owner-lead-queue-ui DS-D2, DS-D4)", { timeout: 60_000 }, () => {
  const CHOICE = { userId: USER, leadId: LEAD, form: "entryCallBack" } as const;
  const field = () => screen.getByLabelText<HTMLInputElement>(H.callBack);
  const pick = (value: string) => fireEvent.change(field(), { target: { value } });

  it("entry_setsACallBack_saysSo", async () => {
    server.history[1] = { ...entry(2), nextActionAt: "2026-12-24T02:00:00Z" };
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    // On a line of its own under the text; the text of the entry stays as it is.
    expect(screen.getByText("Call back: 24/12/2026 09:00")).toBeTruthy();
    expect(rows()).toEqual([["1", en.OwnerLeads.activity.SUBMITTED], ["2", "note 2Call back: 24/12/2026 09:00"], ["3", "note 3"]]);
  });

  it("entry_endsACallBack_saysSo", async () => {
    server.history[2] = { ...entry(3), completedNextActionAt: "2026-12-24T02:00:00.123456Z" };
    await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(screen.getByText("Call-back of 24/12/2026 09:00 done")).toBeTruthy();
    expect(rows()[1]).toEqual(["2", "note 2"]);
  });

  /** Opens the row, chooses a call-back and leaves the page. */
  const chooseAndLeave = async () => {
    const { unmount } = await openLead();
    await press(screen.getByLabelText(H.add));
    pick("2099-01-02T10:00");
    unmount();
  };

  it("keptCallBack_pageOpenedAgain_rowOpens", async () => {
    server.callBack = "2099-01-01T02:00:00Z";
    await chooseAndLeave();
    await openLead();
    expect(field().value).toBe("2099-01-02T10:00");
  });

  it("keptCallBack_leadHasAnotherTime_rowStaysShut", async () => {
    server.callBack = "2099-01-01T02:00:00Z";
    await chooseAndLeave();
    server.callBack = "2099-01-05T02:00:00Z";
    await openLead();
    expect(screen.getByLabelText(H.add)).toBeTruthy();
    expect(screen.queryByLabelText(H.callBack)).toBeNull();
  });

  it("discard_closedLead_forgetsTheCallBack", async () => {
    const { unmount } = await openLead();
    await typeEntry("called, no answer");
    pick("2099-01-02T10:00");
    unmount();
    server.status = "REJECTED";
    await openLead();
    expect(tabDrafts.get(CHOICE)).toBeDefined();
    await press(await screen.findByText(H.discardDraft, { selector: "button" }));
    expect(tabDrafts.get(CHOICE)).toBeUndefined();
  });

  it("lateStatusAnswer_newerCallBack_isKept", async () => {
    const { unmount } = await openLead();
    await waitFor(() => expect(rows()).toHaveLength(3));
    let answerStatus = (): void => undefined;
    server.statusGate = new Promise<void>((resolve) => (answerStatus = resolve));
    await typeEntry("called");
    pick("2099-01-02T10:00");
    fireEvent.change(screen.getByLabelText(H.statusLabel), { target: { value: "CONTACTED" } });
    await save();
    await waitFor(() => expect(server.status).toBe("CONTACTED"));
    unmount();
    await openLead();
    pick("2099-01-03T10:00");
    const newer = tabDrafts.get(CHOICE);
    expect(newer).toContain("2099-01-03T10:00");
    server.reads = [];
    await act(async () => answerStatus());
    await waitFor(() => expect(server.reads).toContain("lead"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(tabDrafts.get(CHOICE)).toBe(newer);
  });
});
