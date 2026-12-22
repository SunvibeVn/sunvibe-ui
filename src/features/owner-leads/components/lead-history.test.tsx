import { act, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { RequireSession, englishSessionTexts } from "@/features/auth/client";
import type { LeadActivity, LeadStatus } from "@/features/lead-shared";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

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
  /** The History, oldest first. */
  history: [] as LeadActivity[],
  /** The reads of the lead itself and of its History, in order. */
  reads: [] as string[],
};

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const summary = () => ({ id: LEAD, status: server.status, version: server.version, lastActivityAt: server.history.at(-1)?.occurredAt });

function saveNote(note: string): Response {
  const activity: LeadActivity = { ...entry(server.history.length + 1), type: "NOTE_ADDED", note, actorUserId: USER, actorName: "Anh Sale" };
  server.history.push(activity);
  return json(201, { activity, lead: summary() });
}

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.endsWith("/auth/session/refresh")) {
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: USER, fullName: "Anh Sale", roles: ["SALE"] } });
  }
  if (pathname.endsWith("/survey")) return json(200, { leadId: LEAD, intentCycle: 1, appointments: [], resumptions: [] });
  if (pathname.endsWith("/activities")) {
    if (request.method === "POST") return saveNote(((await request.json()) as { note: string }).note);
    // The API before sunvibe-server #167 has only the POST on this path.
    return json(405, { code: "MALFORMED_REQUEST", message: "Request method 'GET' is not supported" });
  }
  if (pathname.endsWith("/status-changes")) {
    const { toStatus } = (await request.json()) as { toStatus: LeadStatus };
    server.history.push({ ...entry(server.history.length + 1), type: "STATUS_CHANGED", note: undefined, fromStatus: server.status, toStatus });
    Object.assign(server, { status: toStatus, version: server.version + 1 });
    return json(200, summary());
  }
  if (pathname.endsWith(`/owner-leads/${LEAD}`)) {
    server.reads.push("lead");
    return json(200, { ...summary(), requestCode: "SV-E2EA-AA2D", intent: "LONG_TERM_RENT", activities: server.history, duplicateCandidates: [] });
  }
  return json(200, { items: [] });
}

async function openLead() {
  const page = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequireSession texts={englishSessionTexts}>
        <LeadDetailView leadId={LEAD} />
      </RequireSession>
    </NextIntlClientProvider>,
  );
  await screen.findByRole("heading", { level: 2, name: H.title });
  return page;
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
});

beforeEach(() => {
  Object.assign(server, { status: "ON_HOLD", version: 3, history: entries(3), reads: [] });
  router.replace.mockClear();
  tabDrafts.resetFor(null);
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Pins of the page as it was before the paged read: they stay true against a server that has no such read.
describe("LeadHistory, a server without the paged read", { timeout: 40_000 }, () => {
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
