import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, useEffect, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireRole, RequireSession } from "@/features/auth/client";
import { SessionProvider } from "@/features/auth/public";
import { tabDrafts } from "@/features/lead-shared/client";
import { DraftSessionSync } from "@/features/lead-shared/session-sync";
import en from "@/i18n/messages/en.json";

import { checklistDraftKey, checklistUnansweredKey, readChecklistDraft, readUnanswered, writeChecklistDraft } from "../../lib/checklist/checklist-draft";
import { A, B, emptyContent, ownerMeta, P1, P2, plain, siteMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import type { GroupEdits } from "../../lib/checklist/group-input";
import { unitKey } from "../../lib/checklist/units";
import type { ChecklistContent, ChecklistGroupPath, ChecklistView, MediaList } from "../../types";
import { SurveyCallsProvider } from "../survey/survey-calls-context";
import type { ChecklistController } from "./checklist-context";

// The page saves by itself (survey-checklist AS-1 to AS-24). Only the network, the clock and the router are fakes: the
// server keeps versions and stores what a PUT carries. The takeovers list gives the test the page's controller.
const url = vi.hoisted(() => ({ tab: "edit" }));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(`tab=${url.tab}`),
}));
const probe = vi.hoisted(() => ({ page: null as unknown, hides: () => undefined as void }));
vi.mock("./takeovers-list", async () => {
  const { useChecklistPage } = await import("./checklist-context");
  return {
    TakeoversList: () => {
      const page = useChecklistPage();
      useEffect(() => {
        probe.page = page;
      });
      useLayoutEffect(() => () => probe.hides(), []);
      return null;
    },
  };
});

import { ChecklistPage } from "./checklist-page";

const VIEW = viewOf(emptyContent("PARTS"), 1, { media: { available: true, uploadEnabled: true, setVersion: 3 } });
const KEY = { userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "" };
const NOTE_1 = unitKey.spaceField("dimensions", P1, "layoutNote");
const NOTE_2 = unitKey.spaceField("dimensions", P2, "layoutNote");
const AREA_1 = unitKey.spaceField("dimensions", P1, "area");
const ROUTE = "parts/accessRoute";
const LIST: MediaList = {
  checklistId: VIEW.id,
  setVersion: 3,
  basis: { identificationVersion: 1, conditionVersion: 1, checklistVersion: 1, stateEpoch: 1, viewDigest: "d" },
  uploadEnabled: true,
  servingEnabled: true,
  intakePaused: false,
  canHold: false,
  limits: { maxFileBytes: 20_971_520, maxSelected: 100, selectedCount: 0, maxPending: 20, pendingCount: 0 },
  coverage: [{ spaceId: null, category: "EXTERIOR_ACCESS", state: "MISSING", readyCount: 0, notRequiredReason: null }],
  items: [],
  notAcceptedItems: [],
  removedItems: [],
};

type Json = Record<string, unknown>;
/** `lost`: the server never got it. `storedButLost`: stored, and the answer was lost. */
type Reply = "ok" | "lost" | "storedButLost" | "hold" | { status: number; body?: unknown; retryAfter?: number; stores?: boolean ; /** Of a read: answered by `releaseReads`. */ held?: true };
type Sent = { name: string; body: { expectedVersion: number; correction: unknown; content: Json }; at: number; end(reply?: Reply): Promise<void> };

const server = {
  view: VIEW,
  /** The commands in the order they arrived, and how many were out at once at the worst moment. */
  sent: [] as Sent[],
  out: 0,
  mostOut: 0,
  /** One reply per command, then `always`. */
  replies: [] as Reply[],
  always: "ok" as Reply,
  reads: 0,
  readReply: "ok" as Reply,
  heldReads: [] as (() => void)[],
  refresh: "ok" as "ok" | "down" | "hold" | "forbidden" | "unreadable" | "tokenRefused",
  tokenValid: true,
  user: A,
  releaseRefresh: () => undefined as void,
  /** What the server writes beside the content it stores: who entered it. */
  stamp: (content: Json) => content,
};

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const trimmed = (value: unknown): unknown => {
  if (typeof value === "string") return value.trim() === "" ? null : value.trim();
  if (Array.isArray(value)) return value.map(trimmed);
  return value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, trimmed(item)])) : value;
};

/** `view` with one more version of `group`, holding `content`. */
function changed(view: ChecklistView, group: ChecklistGroupPath, content: unknown, by = "Anh Sale"): ChecklistView {
  const before = view.groups?.[group];
  const entry = { ...before, content, version: (before?.version ?? 0) + 1, updatedAt: new Date().toISOString(), updatedByName: by };
  return { ...view, version: (view.version ?? 0) + 1, groups: { ...view.groups, [group]: entry } } as ChecklistView;
}

/** Stores the body as the server does: an equal content changes nothing (A-17), an old version is refused. */
function store(group: ChecklistGroupPath, body: Sent["body"]): Response {
  const now = server.view.groups?.[group];
  const content = trimmed(body.content);
  const bare = (value: unknown) => JSON.stringify(value, (key, item) => (key === "meta" || key === "fieldMeta" ? undefined : item));
  if (bare({ ...(now?.content as Json), ...(content as Json) }) === bare(now?.content)) return json(200, server.view);
  if (body.expectedVersion !== now?.version) {
    return json(409, { code: "CHECKLIST_CONCURRENT_MODIFICATION", errors: [{ field: "expectedVersion", message: "x" }] });
  }
  server.view = changed(server.view, group, server.stamp({ ...(now.content as Json), ...(content as Json) }));
  return json(200, server.view);
}

async function command(request: Request, name: string, run: (body: Sent["body"]) => Response): Promise<Response> {
  const body = (await request.json()) as Sent["body"];
  server.out += 1;
  server.mostOut = Math.max(server.mostOut, server.out);
  const answered = (reply: Reply): Response => {
    server.out -= 1;
    if (reply === "lost") throw new TypeError("Failed to fetch");
    if (reply === "storedButLost") {
      run(body);
      throw new TypeError("Failed to fetch");
    }
    if (typeof reply === "string") return run(body);
    if (reply.stores === true) run(body);
    return json(reply.status, reply.body, reply.retryAfter === undefined ? {} : { "Retry-After": String(reply.retryAfter) });
  };
  let end: (reply: Reply) => void = () => undefined;
  const held = new Promise<Reply>((resolve) => (end = resolve));
  server.sent.push({ name, body, at: Math.round(performance.now() - opened), end: (reply = "ok") => acted(() => end(reply)) });
  const reply = server.replies.shift() ?? server.always;
  return answered(reply === "hold" ? await held : reply);
}

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const last = pathname.split("/").at(-1) ?? "";
  if (pathname.endsWith("/auth/session/refresh")) {
    if (server.refresh === "hold") await new Promise<void>((resolve) => (server.releaseRefresh = resolve));
    if (server.refresh === "down") return json(503);
    if (server.refresh === "forbidden") return json(403);
    if (server.refresh === "unreadable") return json(200, {});
    if (server.refresh === "tokenRefused")
      return json(200, { accessToken: "at2", expiresIn: 86_400, tokenType: "Bearer", user: { userId: server.user, fullName: "Anh Sale", roles: ["SALE"] } });
    server.tokenValid = true;
    return json(200, { accessToken: "at", expiresIn: 86_400, tokenType: "Bearer", user: { userId: server.user, fullName: "Anh Sale", roles: ["SALE"] } });
  }
  if (!server.tokenValid) return json(401);
  if (last === "media") return json(200, LIST);
  if (request.method === "PUT") return command(request, last, (body) => store(last as ChecklistGroupPath, body));
  if (last === "takeovers") return command(request, last, () => json(201, { checklist: server.view }));
  if (last === "decision") return command(request, last, () => json(200, { checklist: server.view }));
  if (last === "submission") {
    return command(request, last, () => {
      server.view = { ...server.view, version: (server.view.version ?? 0) + 1, status: "SUBMITTED", editable: false, readOnlyReason: "SUBMITTED" } as ChecklistView;
      return json(200, { checklist: server.view });
    });
  }
  server.reads += 1;
  const reply = server.readReply;
  // A read answers what was stored when it arrived, however late its answer is.
  const asked = server.view;
  if (reply === "hold" || (typeof reply !== "string" && reply.held)) await new Promise<void>((resolve) => server.heldReads.push(resolve));
  if (reply === "lost") throw new TypeError("Failed to fetch");
  if (typeof reply === "string") return json(200, asked);
  return json(reply.status, reply.body, reply.retryAfter === undefined ? {} : { "Retry-After": String(reply.retryAfter) });
}

/** The time of the fake clock at which the page was opened; `Sent.at` counts from here. */
let opened = 0;
const flush = async () => {
  for (let turn = 0; turn < 8; turn += 1) await act(() => vi.advanceTimersByTimeAsync(0));
};
/** Does something to the page and lets what follows from it at this moment happen. */
async function acted(run: () => void) {
  await act(async () => run());
  await flush();
}
/** Lets time pass in small steps, so that every answer arrives at the moment it was given. */
async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 500) {
    await act(() => vi.advanceTimersByTimeAsync(Math.min(500, left)));
    await flush();
  }
}

const calls = { getLeadSurvey: () => new Promise<never>(() => undefined), listWards: () => new Promise<never>(() => undefined) };

/** Opens the page as the staff workspace shows it. The clock of the test starts when it is on screen. */
async function open() {
  /** The lead in the address of a page, where it is not the one of the checklist. */
  const addresses = new Map<number, string>();
  const at = (mode: "visible" | "hidden", id: number) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <SessionProvider>
        <DraftSessionSync />
        <RequireSession texts={englishSessionTexts}>
          <RequireRole anyOf={["SALE"]}>
            <SurveyCallsProvider value={calls}>
              {[...below, id].map((each) => (
                <Activity key={each} mode={each === id ? mode : "hidden"}>
                  <ChecklistPage leadId={addresses.get(each) ?? KEY.leadId} checklistId={KEY.checklistId} />
                </Activity>
              ))}
            </SurveyCallsProvider>
          </RequireRole>
        </RequireSession>
      </SessionProvider>
    </NextIntlClientProvider>
  );
  let id = 1;
  /** Pages that stay hidden behind the one on screen, as Next keeps them. */
  let below: number[] = [];
  let mode: "visible" | "hidden" = "visible";
  const { rerender } = render(at(mode, id));
  await flush();
  opened = performance.now();
  const draw = () => acted(() => rerender(at(mode, id)));
  return {
    leave: () => ((mode = "hidden"), draw()),
    back: () => ((mode = "visible"), draw()),
    mountAnew: (leadId: string = KEY.leadId) => ((id += 1), addresses.set(id, leadId), draw()),
    mountAbove: () => ((below = [id]), (id += 1), draw()),
    backBelow: () => ((id = below[0]), (below = []), draw()),
    tab: (tab: string) => ((url.tab = tab), draw()),
  };
}

const page = () => probe.page as ChecklistController;
const autosave = (group: ChecklistGroupPath) => page().autosave.groups[group];
const names = () => server.sent.map((each) => each.name);
const times = () => server.sent.map((each) => each.at);
const noteSent = (index: number, space = 0) => (server.sent[index].body.content.spaces as Json[])[space].layoutNote;
const region = (no: number) => within(screen.getByRole("region", { name: new RegExp(`^G${no} `) }));
const note = (space = 0) => region(3).getAllByRole<HTMLTextAreaElement>("textbox", { name: /^Layout/ })[space];
/** Types as a person can: an event alone would also change a field that is closed. */
const typeIn = (field: HTMLTextAreaElement, value: string) => {
  expect(field.matches(":disabled")).toBe(false);
  return act(async () => void fireEvent.change(field, { target: { value } }));
};
const typeNote = (value: string, space = 0) => typeIn(note(space), value);
const generalNote = () => region(1).getAllByRole<HTMLTextAreaElement>("textbox").at(-1) as HTMLTextAreaElement;
const typeGeneral = (value: string) => typeIn(generalNote(), value);
const press = (no: number, name = "Save") => acted(() => void fireEvent.click(region(no).getByRole("button", { name })));
const statusOf = (no: number) => region(no).getByRole("status").textContent;
const conflictOf = (no: number) => region(no).queryByText("This group changed since you opened it. Compare and choose.") !== null;
const correctionBox = () => region(3).queryByRole("group", { name: "Correction" });
const draftOf = (group: ChecklistGroupPath) => readChecklistDraft(tabDrafts.get(checklistDraftKey({ ...KEY, group })) ?? "");
const kept = () => readUnanswered(tabDrafts.get(checklistUnansweredKey(KEY)) ?? "");
const storedNote = (space = 0) => server.view.groups?.dimensions?.content?.spaces?.[space]?.layoutNote ?? null;

/** Edits written beside those of the group, as its fields write them. */
const edit = (group: ChecklistGroupPath, edits: GroupEdits, created: string[] = []) =>
  act(async () => {
    const before = draftOf(group);
    const version = before?.version ?? server.view.groups?.[group]?.version ?? 1;
    tabDrafts.set(checklistDraftKey({ ...KEY, group }), writeChecklistDraft(version, { ...before?.edits, ...edits }, [...(before?.created ?? []), ...created]));
  });

let sight: DocumentVisibilityState = "visible";
const see = (state: DocumentVisibilityState) => {
  sight = state;
  return acted(() => void document.dispatchEvent(new Event("visibilitychange")));
};
const outOfSight = () => see("hidden");
const inSight = () => see("visible");
const online = () => acted(() => void window.dispatchEvent(new Event("online")));
const releaseReads = () => acted(() => server.heldReads.splice(0).forEach((release) => release()));
const readNow = () => acted(() => void page().reload());

/** The checklist with something other than the empty content stored. */
function storedWith(change: (content: ChecklistContent) => void, overrides: Partial<ChecklistView> = {}): ChecklistView {
  const content = emptyContent("PARTS");
  change(content);
  return { ...viewOf(content), media: VIEW.media, ...overrides };
}
/** B measured P1, so a change of it by A needs a correction. */
const measuredByB = () =>
  storedWith((content) => {
    const meta = siteMeta({ enteredByUserId: B, enteredByName: "Binh Leader", observedByUserId: B, lastSource: "MEASURED" });
    Object.assign(content.dimensions.spaces?.[0] ?? {}, { area: { ...sourced("VALUE", 40, "MEASURED"), meta } });
  });
/** B made the visit: what A enters as seen is recorded as B's sighting. */
const visitedByB = () => ({ ...VIEW, visit: { ...VIEW.visit, performedByUserId: B, performedByName: "Binh Leader" } }) as ChecklistView;
/** Someone else saves another note of P1. */
function otherSaves(text: string) {
  const content = structuredClone(server.view.groups?.dimensions?.content) as { spaces: Json[] };
  content.spaces[0].layoutNote = text;
  server.view = changed(server.view, "dimensions", content, "Binh Leader");
}
const TAKEOVER = { expectedVersion: 1, reason: "Handover", basis: { confirmedOn: "2026-10-23", text: "Told by phone" } };
const STALE: Reply = { status: 409, body: { code: "CHECKLIST_CONCURRENT_MODIFICATION", errors: [{ field: "expectedVersion", message: "x" }] } };
const refusal = (...fields: string[]): Reply => ({ status: 400, body: { code: "VALIDATION_FAILED", errors: fields.map((field) => ({ field, message: "x" })) } });
/** A save the server does not take, and what the status of its group is then. */
const NOT_ACCEPTED: [status: string, reply: Reply, state: string][] = [
  ["400", refusal(), "waiting"],
  ["413", { status: 413 }, "refused"],
  ["422", { status: 422, body: { code: "SURVEYOR_INELIGIBLE" } }, "waiting"],
];

/** Another tab of the browser signs in as B; this tab restores that sign-in until `server.releaseRefresh`. */
async function otherUserSignsIn() {
  Object.assign(server, { refresh: "hold", user: B });
  document.cookie = "sv_signed_in=gen-2; path=/";
  await act(async () => void window.dispatchEvent(new Event("focus")));
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"], now: new Date("2026-10-23T05:00:00Z") });
  Object.assign(server, {
    view: VIEW,
    sent: [],
    out: 0,
    mostOut: 0,
    replies: [],
    always: "ok",
    reads: 0,
    readReply: "ok",
    heldReads: [],
    refresh: "ok",
    tokenValid: true,
    user: A,
    stamp: (content: Json) => content,
  });
  url.tab = "edit";
  sight = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => sight });
  tabDrafts.resetFor(null);
  router.replace.mockClear();
  // jsdom lays nothing out: it has no scrollIntoView.
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
  // A tab that was another user's in the test before takes the first sign-in again.
  window.dispatchEvent(new Event("focus"));
});
afterEach(async () => {
  // As the time limit of a call does: a submit of this test without an answer would hold the pages of the next one.
  server.readReply = "ok";
  for (const each of server.sent) await each.end("lost");
  await releaseReads();
  // The page is taken away after this: it has nothing left to send into the next test.
  tabDrafts.resetFor(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useAutosave: when a change is saved (survey-checklist AS-1, AS-2)", { timeout: 60_000 }, () => {
  it("change_isSaved5sLater_andSaysWhen", async () => {
    await open();
    await typeNote("Two rooms");
    await wait(4_500);
    expect(names()).toEqual([]);
    await wait(500);
    expect(names()).toEqual(["dimensions"]);
    expect(noteSent(0)).toBe("Two rooms");
    expect(statusOf(3)).toMatch(/^Saved .* by Anh Sale$/);
    expect(draftOf("dimensions")).toBeNull();
    expect(kept()).toBeNull();
  });

  it("sameTextAsAfterTheLastAnswer_typedAgain_isSaved", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("Front gat");
    await wait(5_000);
    await typeNote("Front gate");
    await server.sent[0].end();
    await typeNote("Front gat");
    expect(draftOf("dimensions")).toBeNull();
    await typeNote("Front gate");
    await wait(20_000);
    expect(storedNote()).toBe("Front gate");
  });

  it.each(["theTimer", "aLeavingMoment"])("riskChoice_putBack_nothingIsUnsaved: %s", async (when) => {
    server.view = storedWith((content) => {
      content.safety.hazards = { ...content.safety.hazards, state: "UNKNOWN", naReason: null };
    });
    await open();
    const choose = (name: string) => act(async () => void fireEvent.click(within(region(5).getByRole("radiogroup", { name: "Risks" })).getByRole("radio", { name })));
    await choose("None seen");
    expect(draftOf("safety")).not.toBeNull();
    await choose("Not checked");
    if (when === "theTimer") await wait(5_000);
    else await outOfSight();
    expect(names()).toEqual([]);
    expect(draftOf("safety")).toBeNull();
  });

  it("takenBackChoice_ofASaveOnItsWay_theAnswerDecides", async () => {
    server.view = storedWith((content) => {
      content.safety.hazards = { ...content.safety.hazards, state: "UNKNOWN", naReason: null };
    });
    await open();
    const radio = (name: string) => within(region(5).getByRole("radiogroup", { name: "Risks" })).getByRole<HTMLInputElement>("radio", { name });
    const { addHazard, removeHazard } = en.OwnerLeads.checklist.safety;
    server.replies = ["hold"];
    await acted(() => void fireEvent.click(radio("None seen")));
    await wait(5_000);
    await acted(() => void fireEvent.click(radio("Not checked")));
    await press(5, addHazard);
    await press(5, removeHazard);
    await server.sent[0].end();
    expect(radio("None seen").checked).toBe(true);
    expect(draftOf("safety")).toBeNull();
    await wait(30_000);
    expect(names()).toHaveLength(1);
  });

  it("riskChoice_putBack_anotherEditOfTheGroupIsSaved_nothingIsUnsaved", async () => {
    server.view = storedWith((content) => {
      content.safety.hazards = { ...content.safety.hazards, state: "UNKNOWN", naReason: null };
    });
    await open();
    // As the choice leaves it: "None seen", then "Not checked" again.
    await edit("safety", { [unitKey.hazardList]: { state: "UNKNOWN", naReason: null }, "safety/egress": plain("VALUE", "One stair") });
    await wait(5_000);
    expect(names()).toEqual(["safety"]);
    expect(server.view.groups?.safety?.content?.egress?.value).toBe("One stair");
    expect(draftOf("safety")).toBeNull();
  });

  it("dueDuringAConflict_theViewCatchesUp_isSaved", async () => {
    await open();
    await act(async () => tabDrafts.set(checklistDraftKey({ ...KEY, group: "dimensions" }), writeChecklistDraft(2, { [NOTE_1]: "Two rooms" }, [])));
    await wait(6_000);
    expect(names()).toEqual([]);
    otherSaves("Three rooms");
    await readNow();
    expect(noteSent(0)).toBe("Two rooms");
    expect(server.sent[0].body.expectedVersion).toBe(2);
  });

  it("pressedSaveBetween_doesNotMoveTheAutomaticOnes", async () => {
    await open();
    await typeNote("A");
    await wait(6_000);
    await typeNote("AB");
    await wait(1_000);
    await press(3);
    await wait(1_000);
    await typeNote("ABC");
    await wait(30_000);
    // The one at 7 s was pressed; the next by itself starts 20 s after the one at 5 s.
    expect(times()).toEqual([5_000, 7_000, 25_000]);
  });

  it("heldGroupIsDue_theReadyGroupBehindItGoes_andNoTimerSpins", async () => {
    await open();
    await wait(30_000);
    const idle = vi.getTimerCount();
    await edit("dimensions", { [AREA_1]: sourced("VALUE", null) });
    await typeGeneral("Gate is red");
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
    expect(autosave("dimensions")).toEqual({ state: "waiting", held: { reason: "invalid", count: 1 } });
    await wait(20_000);
    expect(names()).toEqual(["identification"]);
    expect(vi.getTimerCount()).toBe(idle);

    await typeNote("Two rooms");
    await wait(4_500);
    expect(names()).toHaveLength(1);
    await wait(500);
    expect(names()).toEqual(["identification", "dimensions"]);
    expect(Object.keys(draftOf("dimensions")?.edits ?? {})).toEqual([AREA_1]);
  });
});

describe("useAutosave: leaving moments (survey-checklist AS-3, AS-D13)", { timeout: 60_000 }, () => {
  it("outOfSight_twoReadyGroups_bothGo_oneAfterTheOther", async () => {
    await open();
    await typeNote("Two rooms");
    await typeGeneral("Gate is red");
    await outOfSight();
    expect(names().sort()).toEqual(["dimensions", "identification"]);
    expect(times()).toEqual([0, 0]);
    expect(server.mostOut).toBe(1);
  });

  it("outOfSight_duringASave_theNewerTextFollows", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("A");
    await wait(5_000);
    await typeNote("AB");
    await outOfSight();
    expect(names()).toHaveLength(1);
    await server.sent[0].end();
    expect(names()).toHaveLength(2);
    expect(noteSent(1)).toBe("AB");
    expect(server.sent[1].body.expectedVersion).toBe(2);
  });

  it("outOfSight_saveKept_itGoesFirst_theOthersOnlyAfterItsAnswer", async () => {
    await open();
    server.replies = ["lost", "hold"];
    await typeNote("Two rooms");
    await wait(5_000);
    await typeGeneral("Gate is red");
    await outOfSight();
    expect(names()).toEqual(["dimensions", "dimensions"]);
    expect(server.sent[1].body).toEqual(server.sent[0].body);
    await server.sent[1].end();
    expect(names()).toEqual(["dimensions", "dimensions", "identification"]);
  });

  it("outOfSight_duringANamed429_nothingGoes", async () => {
    await open();
    server.replies = [{ status: 429, retryAfter: 30 }];
    await typeNote("Two rooms");
    await wait(5_000);
    await typeGeneral("Gate is red");
    await outOfSight();
    expect(names()).toHaveLength(1);
  });

  it("tabChange_sendsAtOnce", async () => {
    const { tab } = await open();
    await typeNote("Two rooms");
    await tab("preview");
    expect(names()).toEqual(["dimensions"]);
    expect(times()).toEqual([0]);
  });

  it("pageLeft_sendsFromTheTab_andItsAnswerIsKept", async () => {
    const { leave } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await leave();
    expect(names()).toEqual(["dimensions"]);
    await server.sent[0].end();
    expect(draftOf("dimensions")).toBeNull();
    expect(kept()).toBeNull();
    expect(storedNote()).toBe("Two rooms");
  });

  it("secondLeavingMoment_duringARun_sendsWhatWasTypedSince", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("A");
    await outOfSight();
    await inSight();
    await typeNote("AB");
    await outOfSight();
    expect(names()).toHaveLength(1);
    await server.sent[0].end();
    expect([noteSent(0), noteSent(1)]).toEqual(["A", "AB"]);
    expect(names()).toHaveLength(2);
    expect(server.mostOut).toBe(1);
  });

  it("pageLeft_duringASave_theNewerTextFollows", async () => {
    const { leave } = await open();
    server.replies = ["hold"];
    await typeNote("A");
    await wait(5_000);
    await typeNote("AB");
    await leave();
    expect(names()).toHaveLength(1);
    await server.sent[0].end();
    expect(noteSent(1)).toBe("AB");
    expect(draftOf("dimensions")).toBeNull();
  });

  it("leavingCalled_sendsAtOnce", async () => {
    await open();
    await typeNote("Two rooms");
    await act(async () => page().autosave.leaving());
    await flush();
    expect(names()).toEqual(["dimensions"]);
  });
});

describe("useAutosave: typing goes on during a save (survey-checklist AS-4, AS-5)", { timeout: 60_000 }, () => {
  it("automaticSave_fieldsStayUsable_focusAndCaretStay", async () => {
    await open();
    server.replies = ["hold"];
    const box = note();
    box.focus();
    await typeNote("Two rooms");
    box.setSelectionRange(3, 3);
    await wait(5_000);
    expect(names()).toHaveLength(1);
    const now = () => [document.activeElement === box, box.disabled, box.readOnly, box.selectionStart, note() === box];
    expect(now()).toEqual([true, false, false, 3, true]);
    await server.sent[0].end();
    expect(now()).toEqual([true, false, false, 3, true]);
  });

  it("typedDuringTheSave_isSentNext_noConflict", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("A");
    await wait(5_000);
    await typeNote("AB");
    await server.sent[0].end();
    expect(note().value).toBe("AB");
    expect(conflictOf(3)).toBe(false);
    await wait(20_000);
    expect(times()).toEqual([5_000, 25_000]);
    expect(noteSent(1)).toBe("AB");
    expect(storedNote()).toBe("AB");
  });

  it("readBeforeTheAnswer_noConflict", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("A");
    await wait(5_000);
    store("dimensions", server.sent[0].body);
    await readNow();
    expect(conflictOf(3)).toBe(false);
    await typeNote("AB");
    await server.sent[0].end();
    expect(conflictOf(3)).toBe(false);
    expect(draftOf("dimensions")).toEqual({ version: 2, edits: { [NOTE_1]: "AB" }, created: [] });
  });

  it("spaceAddedAndRemovedDuringTheSave_waitsForSave", async () => {
    const P3 = "01JE2ESPACE000000000000P03";
    await open();
    server.replies = ["hold"];
    await edit("identification", { [unitKey.space(P3)]: { spaceId: P3, code: "P3", location: "Attic", description: null } }, [unitKey.space(P3)]);
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
    await act(async () => void fireEvent.click(region(1).getByRole("button", { name: "Remove P3" })));
    await server.sent[0].end();
    await wait(40_000);
    // The space is stored now: taking it away again is a removal, which waits for Save.
    expect(names()).toHaveLength(1);
    expect(autosave("identification")).toEqual({ state: "waiting", held: { reason: "cascade", count: 1 } });
  });
});

describe("useAutosave: what waits for the person (survey-checklist AS-9, AS-10, AS-11)", { timeout: 60_000 }, () => {
  it("heldEdits_leavingMoment_areNotSent", async () => {
    server.view = measuredByB();
    await open();
    await edit("dimensions", { [AREA_1]: sourced("VALUE", 35, "MEASURED") });
    await edit("identification", { [unitKey.space(P2)]: null });
    await outOfSight();
    expect(names()).toEqual([]);
    expect(autosave("dimensions")).toEqual({ state: "waiting", held: { reason: "correction", count: 1 } });
    expect(autosave("identification")).toEqual({ state: "waiting", held: { reason: "cascade", count: 1 } });
  });

  it("unfinishedNumber_waitsAlsoOnLeaving_theOthersGo_saveSendsIt", async () => {
    await open();
    await typeNote("call 0900 000 00");
    await typeNote("Attic", 1);
    await wait(5_000);
    expect(names()).toEqual(["dimensions"]);
    expect([noteSent(0, 0), noteSent(0, 1)]).toEqual([null, "Attic"]);
    expect(statusOf(3)).toBe("Not saved yet: a text may hold part of a phone number. Change it, or choose Save to store it as it is.");
    expect(note().value).toBe("call 0900 000 00");
    await outOfSight();
    await inSight();
    await wait(60_000);
    expect(names()).toHaveLength(1);

    await press(3);
    expect(names()).toHaveLength(2);
    expect(storedNote()).toBe("call 0900 000 00");
    expect(draftOf("dimensions")).toBeNull();
  });

  it.each(["tabChange", "sendReady"])("unfinishedNumber_waitsAt: %s", async (when) => {
    const { tab } = await open();
    await typeNote("call 0900 000 00");
    await typeGeneral("Gate is red");
    if (when === "tabChange") await tab("preview");
    else await acted(() => void page().autosave.sendReady());
    expect(names()).toEqual(["identification"]);
    expect(Object.keys(draftOf("dimensions")?.edits ?? {})).toEqual([NOTE_1]);
  });

  it("unfinishedNumber_takenOut_isSaved5sLater", async () => {
    await open();
    await typeNote("call 0900 00");
    await wait(10_000);
    expect(names()).toEqual([]);
    await typeNote("call the office");
    await wait(5_000);
    expect(storedNote()).toBe("call the office");
    expect(draftOf("dimensions")).toBeNull();
  });

  it("serverAsksForACorrection_boxStaysShut_saveOpensIt", async () => {
    await open();
    server.replies = [refusal("correction"), refusal("correction")];
    await typeNote("Two rooms");
    await wait(40_000);
    expect(names()).toHaveLength(1);
    expect(correctionBox()).toBeNull();
    expect(autosave("dimensions")).toMatchObject({ state: "waiting", held: { reason: "correction" } });
    await press(3);
    expect(names()).toHaveLength(2);
    expect(correctionBox()).not.toBeNull();
  });

  it("otherName_focusLeavesTheGroup_isSaved5sLater", async () => {
    server.view = visitedByB();
    await open();
    await edit("parts", { [ROUTE]: plain("VALUE", "Front ga") });
    region(2).getAllByRole("textbox")[0].focus();
    await wait(30_000);
    expect(names()).toEqual([]);
    expect(autosave("parts")).toEqual({ state: "waiting", held: { reason: "other", count: 1 } });
    await act(async () => note().focus());
    await wait(4_500);
    expect(names()).toEqual([]);
    await wait(500);
    expect(names()).toEqual(["parts"]);
  });

  it("otherNameAndAnIncompleteEntry_focusLeaves_theFinishedOneIsSaved", async () => {
    server.view = visitedByB();
    await open();
    await edit("parts", { [ROUTE]: plain("VALUE", "Front gate"), "parts/totalFloors": sourced("VALUE", null) });
    region(2).getAllByRole("textbox")[0].focus();
    await wait(10_000);
    // The incomplete entry is the reason shown, and hides that a finished value waits for the focus.
    expect(autosave("parts")).toEqual({ state: "waiting", held: { reason: "invalid", count: 1 } });
    await act(async () => note().focus());
    await wait(5_000);
    expect(names()).toEqual(["parts"]);
    expect(Object.keys(draftOf("parts")?.edits ?? {})).toEqual(["parts/totalFloors"]);
  });
});

describe("useAutosave: the code of a space while it is typed (survey-checklist AS-D2, SV-445)", { timeout: 60_000 }, () => {
  const code = (space = 1) => region(1).getAllByRole<HTMLInputElement>("textbox", { name: /^Code/ })[space];
  const place = () => region(1).getAllByRole("textbox", { name: /^Where it is/ })[1];
  const typeCode = async (value: string) => {
    await act(async () => code().focus());
    await act(async () => void fireEvent.change(code(), { target: { value } }));
  };
  const codesSent = () => server.sent.map((each) => (each.body.content.spaces as Json[])[1].code);
  const NOT_SAVED = "Not saved yet: a text may hold part of a phone number. Change it, or choose Save to store it as it is.";

  it("nineDigits_waitWhileTheFieldIsInUse_theOtherEditsGo_theTenthIsRefused", async () => {
    await open();
    await typeGeneral("Gate is red");
    await typeCode("0900 000 00");
    await wait(5_000);
    expect(codesSent()).toEqual(["P2"]);
    expect(server.sent[0].body.content.generalNote).toBe("Gate is red");
    expect(statusOf(1)).toBe(NOT_SAVED);

    await typeCode("0900 000 000");
    await wait(60_000);
    expect(names()).toHaveLength(1);
    expect(autosave("identification")).toEqual({ state: "waiting", held: { reason: "invalid", count: 1 } });
    expect(code().value).toBe("0900 000 000");
  });

  it("validCodeOfNineDigits_isSavedOnceAfterTheFieldWasLeft", async () => {
    await open();
    await typeCode("101 202/303");
    await wait(60_000);
    expect(names()).toEqual([]);
    await act(async () => place().focus());
    expect(statusOf(1)).toBe("Unsaved changes");
    await wait(4_500);
    expect(names()).toEqual([]);
    await wait(500);
    expect(codesSent()).toEqual(["101 202/303"]);
    await wait(60_000);
    expect(names()).toHaveLength(1);
    expect(draftOf("identification")).toBeNull();
  });

  it("rangeOfEightDigits_isSavedWhileTheFieldIsInUse", async () => {
    await open();
    await typeCode("0801-0805");
    await wait(5_000);
    expect(codesSent()).toEqual(["0801-0805"]);
  });

  it("pageOutOfSight_whileNineDigitsStandInTheField_areNotSentAndNamed", async () => {
    await open();
    await typeCode("0900 000 00");
    await outOfSight();
    expect(names()).toEqual([]);
    expect(statusOf(1)).toBe(NOT_SAVED);
    await inSight();
    await wait(60_000);
    expect(names()).toEqual([]);
    expect(Object.keys(draftOf("identification")?.edits ?? {})).toEqual([unitKey.space(P2)]);
  });

  it("pageOutOfSight_theOtherEditsGo_andTheCodeOnceItsFieldWasLeft", async () => {
    await open();
    await typeGeneral("Gate is red");
    await typeCode("101 202 303");
    await outOfSight();
    expect(codesSent()).toEqual(["P2"]);
    expect(server.sent[0].body.content.generalNote).toBe("Gate is red");
    await inSight();
    await wait(60_000);
    expect(names()).toHaveLength(1);
    await act(async () => place().focus());
    await wait(5_000);
    expect(codesSent()).toEqual(["P2", "101 202 303"]);
  });

  /** The browser takes the focus from a field that is gone or hidden; jsdom leaves it there. */
  const focusOnNothing = () => vi.spyOn(document, "activeElement", "get").mockReturnValue(document.body);
  const isHeld = () => expect(Object.keys(draftOf("identification")?.edits ?? {})).toEqual([unitKey.space(P2)]);

  it("tabChange_fromTheField_sendsNothing_alsoNotAfterTheReturn", async () => {
    const { tab } = await open();
    await typeCode("0900 000 00");
    await tab("preview");
    expect(names()).toEqual([]);
    await tab("edit");
    await wait(60_000);
    await outOfSight();
    expect(names()).toEqual([]);
    isHeld();
    expect(statusOf(1)).toBe(NOT_SAVED);
  });

  it("tabChange_afterTheFieldWasLeft_sendsTheCodeAtOnce", async () => {
    const { tab } = await open();
    await typeCode("101 202 303");
    await act(async () => place().focus());
    await tab("preview");
    expect(codesSent()).toEqual(["101 202 303"]);
  });

  it("routeLeft_fromTheField_sendsNothing_alsoNotAfterTheReturn_untilTheFieldIsLeft", async () => {
    const { leave, back } = await open();
    await typeCode("101 202 303");
    const focus = focusOnNothing();
    await leave();
    expect(names()).toEqual([]);
    await back();
    await wait(60_000);
    expect(names()).toEqual([]);
    isHeld();
    focus.mockRestore();
    await act(async () => code().focus());
    await act(async () => place().focus());
    await wait(5_000);
    expect(codesSent()).toEqual(["101 202 303"]);
  });

  it("routeHidden_theBrowserTakesTheFocus_isNotLeavingTheField", async () => {
    const { leave, back } = await open();
    await typeCode("0900 000 00");
    const field = code();
    const focus = focusOnNothing();
    probe.hides = () => void fireEvent.focusOut(field);
    await leave();
    probe.hides = () => undefined;
    await back();
    await wait(60_000);
    focus.mockRestore();
    expect(names()).toEqual([]);
    isHeld();
  });

  it("pageMountedAnew_whileACodeWaits_goesOnWaiting", async () => {
    const { mountAnew } = await open();
    await typeCode("0900 000 00");
    await mountAnew();
    await wait(60_000);
    expect(names()).toEqual([]);
    expect(statusOf(1)).toBe(NOT_SAVED);
  });

  it("commandForbidden_theFieldsComeBack_theCodeStaysOut", async () => {
    await open();
    await typeCode("0900 000 00");
    server.replies = [{ status: 403 }];
    await typeNote("Two rooms");
    await wait(10_000);
    await typeGeneral("Gate is red");
    await wait(30_000);
    expect(server.sent.filter((each) => each.name === "identification").map((each) => (each.body.content.spaces as Json[])[1].code)).toEqual(["P2"]);
    isHeld();
  });

  it.each(["gone", "disabled"])("fieldTakenAwayByThePage_isNotLeavingIt: %s", async (how) => {
    await open();
    await typeCode("0900 000 00");
    const field = code();
    const box = field.closest("[data-code-of]") as HTMLElement;
    const [parent, next] = [box.parentNode as Node, box.nextSibling];
    const focus = focusOnNothing();
    await act(async () => {
      fireEvent.focusOut(field);
      if (how === "gone") box.remove();
      else field.disabled = true;
    });
    if (how === "gone") parent.insertBefore(box, next);
    field.disabled = false;
    await wait(60_000);
    focus.mockRestore();
    expect(names()).toEqual([]);
    isHeld();
  });

  it("windowLosesTheFocus_isNotLeavingTheField", async () => {
    await open();
    await typeCode("0900 000 00");
    await act(async () => void fireEvent.focusOut(code()));
    await wait(60_000);
    await outOfSight();
    expect(names()).toEqual([]);
    isHeld();
  });

  it("focusTakenWhileThePageIsOutOfSight_isNotLeavingTheField", async () => {
    await open();
    await typeCode("0900 000 00");
    await outOfSight();
    const focus = focusOnNothing();
    await act(async () => void fireEvent.focusOut(code()));
    await inSight();
    await wait(60_000);
    focus.mockRestore();
    expect(names()).toEqual([]);
    isHeld();
  });

  describe("submitPressed_thenTypingInTheField", () => {
    const typesAfterSubmit = async (reply: Reply) => {
      server.view = { ...VIEW, readiness: { ...VIEW.readiness, submissionAvailable: true } } as ChecklistView;
      HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        this.open = true;
        this.querySelector<HTMLElement>("button")?.focus();
      };
      HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
        this.open = false;
      };
      await open();
      server.replies = ["hold"];
      await typeNote("Two rooms");
      await acted(() => void fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.submit.button })));
      await typeCode("0900 000 00");
      await server.sent[0].end(reply);
    };
    const codeSent = () => names().includes("identification");

    it("theDialogOpens_isNotLeavingIt", async () => {
      await typesAfterSubmit("ok");
      expect(document.activeElement?.closest("dialog")).not.toBeNull();
      await wait(60_000);
      expect(codeSent()).toBe(false);
      isHeld();
    });

    it("noAnswer_theFocusStaysInTheField", async () => {
      await typesAfterSubmit("lost");
      expect(screen.getAllByText("Not saved yet. We keep trying while this page is on screen.").length).toBeGreaterThan(0);
      expect(document.activeElement).toBe(code());
      await wait(60_000);
      expect(codeSent()).toBe(false);
      isHeld();
      // The save went again by itself and was answered: nothing says "not saved yet" any more (SV-479).
      expect(storedNote()).toBe("Two rooms");
      expect(screen.queryByText("Not saved yet. We keep trying while this page is on screen.")).toBeNull();
      expect(document.activeElement).toBe(code());
    });
  });

  it("backInTheField_beforeThePauseEnds_theCodeWaitsAgain", async () => {
    await open();
    await typeCode("101 202 303");
    await act(async () => place().focus());
    await wait(3_000);
    await act(async () => code().focus());
    await wait(60_000);
    expect(names()).toEqual([]);
    await act(async () => place().focus());
    await wait(5_000);
    expect(codesSent()).toEqual(["101 202 303"]);
  });

  it.each([
    ["a note", () => typeGeneral("Gate is red")],
    ["a short code", () => typeCode("0801-0805")],
  ])("goingOnInTheGroup_isNoNewChange: %s", async (_what, type) => {
    await open();
    await type();
    await wait(3_000);
    await act(async () => place().focus());
    await wait(2_000);
    expect(times()).toEqual([5_000]);
  });

  it("pressedSave_sendsAValidCodeFromTheField", async () => {
    await open();
    await typeCode("101 202 303");
    await press(1);
    expect(codesSent()).toEqual(["101 202 303"]);
  });
});

describe("useAutosave: how a statement reached the person, on a phone (survey-checklist W16-45)", { timeout: 60_000 }, () => {
  const RULES = unitKey.commonTerm("houseRules");
  const heard = (relayBasis: string | null) =>
    sourced("VALUE", "No smoking", "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis });
  const box = () => region(8).queryByRole<HTMLTextAreaElement>("textbox", { name: /^How it reached you/ });
  const type = (value: string) => act(async () => void fireEvent.change(box() as HTMLElement, { target: { value } }));
  const relaySent = (index: number) => ((server.sent[index].body.content.common as Json).houseRules as Json).relayBasis;
  /** The value, the date and the receiver are filled in, and the person is in the box. */
  async function fillIn() {
    server.stamp = (content) => {
      const common = content.common as Json;
      return { ...content, common: { ...common, houseRules: { ...(common.houseRules as Json), meta: ownerMeta(B, "2026-10-20", A) } } };
    };
    const shown = await open();
    await edit("terms", { [RULES]: heard(null) });
    await act(async () => box()?.focus());
    return shown;
  }
  /** Save, then the correction the box asks for. */
  async function saveWithAReason() {
    await press(8);
    const correction = within(region(8).getByRole("group", { name: "Correction" }));
    const fill = (label: RegExp, value: string) => fireEvent.change(correction.getByLabelText(label), { target: { value } });
    fill(/^Reason for the correction/, "I had not finished the text");
    fill(/^Date of the basis/, "2026-10-23");
    fill(/^Basis/, "Her message");
    await press(8, "Save with the correction");
  }

  it("phone_boxEmpty_appSwitched_nothingIsSent_andTheyGoOn", async () => {
    await fillIn();
    await outOfSight();
    expect(names()).toEqual([]);
    expect(autosave("terms")).toEqual({ state: "waiting", held: { reason: "invalid", count: 1 } });
    await inSight();
    expect(draftOf("terms")?.edits).toEqual({ [RULES]: heard(null) });
    expect(box()?.value).toBe("");
  });

  it("phone_switchedInTheMiddleOfAWord_theBoxIsOpenWithIt_andIsFinishedWithACorrection", async () => {
    await fillIn();
    await type("Her mess");
    await outOfSight();
    expect(names()).toEqual(["terms"]);
    expect(relaySent(0)).toBe("Her mess");
    await inSight();
    expect(draftOf("terms")).toBeNull();
    expect(box()?.value).toBe("Her mess");

    await type("Her message by phone");
    await wait(10_000);
    expect(names()).toHaveLength(1);
    expect(autosave("terms")).toEqual({ state: "waiting", held: { reason: "correction", count: 1 } });
    await saveWithAReason();
    expect(names()).toHaveLength(2);
    expect(relaySent(1)).toBe("Her message by phone");
    expect(server.sent[1].body.correction).toMatchObject({ reason: "I had not finished the text" });
    expect(draftOf("terms")).toBeNull();
  });

  it("phone_typingOnDuringTheSave_isOnScreenAfterTheAnswer_andWaits", async () => {
    await fillIn();
    await type("Her mess");
    server.replies = ["hold"];
    await outOfSight();
    await inSight();
    const field = box();
    await type("Her message");
    await server.sent[0].end();
    expect(box()).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(box()?.value).toBe("Her message");
    expect(region(8).queryByText(/^Not kept:/)).toBeNull();
    await wait(10_000);
    expect(names()).toHaveLength(1);
    expect(autosave("terms")).toEqual({ state: "waiting", held: { reason: "correction", count: 1 } });
  });

  it("phone_tabClosedAfterTheSave_theBoxIsOpenOnTheNextVisit", async () => {
    const shown = await fillIn();
    await type("Her mess");
    await outOfSight();
    tabDrafts.resetFor(null);
    await inSight();
    await shown.mountAnew();
    expect(box()?.value).toBe("Her mess");
    await type("Her message by phone");
    await saveWithAReason();
    expect(relaySent(1)).toBe("Her message by phone");
  });

  it("phone_finishedAndLeft_isSent", async () => {
    await fillIn();
    await type("Her message");
    await wait(10_000);
    expect(names()).toEqual([]);
    expect(autosave("terms")).toEqual({ state: "waiting", held: { reason: "other", count: 1 } });
    await act(async () => note().focus());
    await wait(5_000);
    expect(names()).toEqual(["terms"]);
    expect(relaySent(0)).toBe("Her message");
    expect(server.sent[0].body.correction).toBeNull();
  });

  it("phone_boxOfAnotherPersonsStatementEmptied_saveMarksIt", async () => {
    server.view = storedWith((content) => {
      Object.assign(content.terms.common ?? {}, { houseRules: { ...heard("Told in the office"), meta: ownerMeta(B, "2026-10-20", B) } });
    });
    await open();
    expect(box()).toBeNull();
    await act(async () => void fireEvent.change(region(8).getByLabelText(/^House rules/, { selector: "textarea" }), { target: { value: "No pets" } }));
    expect(box()?.value).toBe("");
    await outOfSight();
    expect(names()).toEqual([]);
    await inSight();
    await press(8);
    expect(names()).toEqual([]);
    expect(box()?.getAttribute("aria-invalid")).toBe("true");
  });

  it.each(["isStored", "isRefused", "hasThree5xx", "findsAReadOnlyPage"])("phone_anotherPersonsStatementPutBackDuringTheSave_theirWordsAreNotSent: %s", async (end) => {
    server.view = storedWith((content) => {
      Object.assign(content.terms.common ?? {}, { houseRules: { ...heard("Told in the office"), confirmedOn: "2026-10-19", meta: ownerMeta(B, "2026-10-19", B) } });
    });
    server.stamp = (content) => {
      const common = content.common as Json;
      return { ...content, common: { ...common, houseRules: { ...(common.houseRules as Json), meta: ownerMeta(B, "2026-10-20", A) } } };
    };
    await open();
    const said = (value: string) => act(async () => void fireEvent.change(region(8).getByLabelText(/^Date the owner said it/), { target: { value } }));
    await said("2026-10-20");
    await type("Her message");
    server.replies = ["hold"];
    await outOfSight();
    expect(names()).toEqual(["terms"]);
    await inSight();
    await said("2026-10-19");
    expect(box()).toBeNull();
    if (end === "hasThree5xx") server.always = { status: 500 };
    await server.sent[0].end(end === "isStored" ? "ok" : end === "isRefused" ? refusal("content") : { status: 500 });
    if (end === "hasThree5xx") await wait(40_000);
    if (end === "findsAReadOnlyPage") {
      server.view = { ...server.view, version: 2, editable: false, readOnlyReason: "NOT_ASSIGNEE" } as ChecklistView;
      await readNow();
      expect(kept()).toBeNull();
      expect(draftOf("terms")).toBeNull();
      return;
    }
    if (end !== "isStored") {
      expect(kept()).toBeNull();
      // The stored statement is B's still, and nothing of it is changed.
      expect(draftOf("terms")).toBeNull();
      expect(box()).toBeNull();
      return;
    }
    expect(box()?.value).toBe("");
    await act(async () => note().focus());
    await wait(10_000);
    expect(names()).toHaveLength(1);
    // The older date asks for a correction, and before that Save asks for the text.
    expect(autosave("terms")).toMatchObject({ state: "waiting" });
    await press(8);
    expect(names()).toHaveLength(1);
    expect(box()?.getAttribute("aria-invalid")).toBe("true");
  });

  it("phone_halfTextOfAFixReport_isStored_andFinishedInTheOpenBox", async () => {
    const RISK = unitKey.hazard("H1");
    const report = {
      hazardId: "H1",
      spaceId: null,
      previous: null,
      description: "Loose rail",
      severity: "MINOR",
      status: "OWNER_REPORTED_FIXED",
      statusNote: "Fixed",
      ownerReportedOn: "2026-10-20",
      receivedByUserId: B,
      relayBasis: null,
    };
    const relay = () => region(5).queryByRole<HTMLTextAreaElement>("textbox", { name: /^How it reached you/ });
    const typeRelay = (value: string) => act(async () => void fireEvent.change(relay() as HTMLElement, { target: { value } }));
    server.stamp = (content) => {
      const hazards = content.hazards as { value: Json[] };
      return { ...content, hazards: { ...hazards, meta: siteMeta(), value: hazards.value.map((risk) => ({ ...risk, meta: siteMeta() })) } };
    };
    await open();
    await edit("safety", { [unitKey.hazardList]: { state: "VALUE", naReason: null }, [RISK]: report }, [RISK]);
    await act(async () => relay()?.focus());
    await typeRelay("Her mess");
    // A made the visit, but B heard the owner: it waits while the person is in the group.
    await wait(10_000);
    expect(names()).toEqual([]);
    server.replies = ["hold"];
    await outOfSight();
    await inSight();
    await typeRelay("Her message");
    await server.sent[0].end();
    expect(relay()?.value).toBe("Her message");
    await wait(10_000);
    expect(names()).toEqual(["safety"]);
    expect(autosave("safety")).toEqual({ state: "waiting", held: { reason: "correction", count: 1 } });
  });

  it("draftOnAnOlderVersion_overOnesOwnText_staysAConflict", async () => {
    // AS-D12 lets a draft go that says nothing else; this text says something, and it is the person's own.
    server.view = storedWith((content) => {
      Object.assign(content.terms.common ?? {}, { houseRules: { ...heard("Told in the office"), meta: ownerMeta(B, "2026-10-20", A) } });
    });
    await open();
    await edit("terms", { [RULES]: heard("Her message") });
    server.view = changed(server.view, "terms", structuredClone(server.view.groups?.terms?.content));
    await readNow();
    expect(draftOf("terms")?.edits).toEqual({ [RULES]: heard("Her message") });
    expect(conflictOf(8)).toBe(true);
  });
});

describe("useAutosave: one command at a time (survey-checklist AS-12)", { timeout: 60_000 }, () => {
  it("pressedSave_duringAnAutomaticOne_runsAfterIt", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await wait(5_000);
    await typeGeneral("Gate is red");
    await press(1);
    expect(names()).toEqual(["dimensions"]);
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions", "identification"]);
    expect(statusOf(1)).toMatch(/^Saved /);
  });

  it("takeover_duringAnAutomaticSave_runsAfterIt", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await wait(5_000);
    await act(async () => void page().takeOver({ expectedVersion: 1, reason: "Handover", basis: { confirmedOn: "2026-10-23", text: "By phone" } }));
    await flush();
    expect(names()).toEqual(["dimensions"]);
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions", "takeovers"]);
  });

  it("neverTwoCommandsAtOnce", async () => {
    await open();
    server.replies = ["hold", "hold", "hold"];
    await typeNote("A");
    await typeGeneral("Gate is red");
    await edit("parts", { [ROUTE]: plain("VALUE", "Lane") });
    await wait(5_000);
    await press(1);
    await typeNote("AB");
    await outOfSight();
    await online();
    for (let index = 0; index < 3; index += 1) await server.sent[index].end();
    await wait(30_000);
    expect(server.mostOut).toBe(1);
    expect([storedNote(), server.view.groups?.identification?.content?.generalNote]).toEqual(["AB", "Gate is red"]);
  });
});

describe("useAutosave: no answer (survey-checklist AS-13)", { timeout: 60_000 }, () => {
  it("noNetwork_triesAgainAfter5s15s45sThen60s", async () => {
    await open();
    server.always = "lost";
    await typeNote("Two rooms");
    await wait(190_000);
    expect(times()).toEqual([5_000, 10_000, 25_000, 70_000, 130_000, 190_000]);
    expect(new Set(server.sent.map((each) => JSON.stringify(each.body))).size).toBe(1);
    expect(autosave("dimensions")).toMatchObject({ state: "network" });
    expect(page().autosave.offline).toEqual(["dimensions"]);
  });

  it("typingElsewhere_whileASaveIsKept_addsNoTry", async () => {
    await open();
    server.always = "lost";
    await typeNote("Two rooms");
    await wait(6_000);
    await typeGeneral("Gate is red");
    await wait(19_000);
    expect(times()).toEqual([5_000, 10_000, 25_000]);
    expect(new Set(names())).toEqual(new Set(["dimensions"]));
    expect(page().autosave.offline).toEqual(["identification", "dimensions"]);
  });

  it("typingElsewhere_duringANamed429_addsNoTry", async () => {
    await open();
    server.replies = [{ status: 429, retryAfter: 30 }];
    await typeNote("Two rooms");
    await wait(6_000);
    await typeGeneral("Gate is red");
    await wait(28_500);
    expect(times()).toEqual([5_000]);
    await wait(500);
    expect(names()).toEqual(["dimensions", "dimensions", "identification"]);
  });

  it("online_triesAtOnce_butNotWithin5s", async () => {
    await open();
    server.always = "lost";
    await typeNote("Two rooms");
    await wait(12_000);
    await online();
    expect(times()).toEqual([5_000, 10_000]);
    await wait(3_000);
    expect(times()).toEqual([5_000, 10_000, 15_000]);
    await wait(15_000);
    await online();
    expect(times()).toEqual([5_000, 10_000, 15_000, 30_000]);
  });

  it("named429_ofManyWeeks_noTimerSpins", async () => {
    const armed = vi.spyOn(globalThis, "setTimeout");
    await open();
    server.replies = [{ status: 429, retryAfter: 3_000_000 }];
    await typeNote("Two rooms");
    await wait(10_000);
    expect(names()).toHaveLength(1);
    // A browser fires a timer above this at once.
    expect(Math.max(...armed.mock.calls.map(([, ms]) => ms ?? 0))).toBeLessThan(2 ** 31);
  });

  it("named429_isKept", async () => {
    await open();
    server.replies = [{ status: 429, retryAfter: 30 }];
    await typeNote("Two rooms");
    await wait(20_000);
    await online();
    await outOfSight();
    await inSight();
    await wait(14_500);
    expect(times()).toEqual([5_000]);
    await wait(500);
    expect(times()).toEqual([5_000, 35_000]);
  });

  it("named429_pageLeftAndOpenedAgain_isKept", async () => {
    const { leave, back } = await open();
    server.replies = [{ status: 429, retryAfter: 60 }];
    await typeNote("Two rooms");
    await wait(10_000);
    await leave();
    await back();
    await wait(54_500);
    expect(times()).toEqual([5_000]);
    await wait(500);
    expect(times()).toEqual([5_000, 65_000]);
  });

  it("hiddenForAnHour_backInSight_sendsOnce", async () => {
    await open();
    server.replies = ["lost", "lost"];
    await typeNote("Two rooms");
    await wait(6_000);
    await outOfSight();
    expect(names()).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(3_600_000));
    await flush();
    expect(names()).toHaveLength(2);
    await inSight();
    expect(names()).toHaveLength(3);
    await wait(60_000);
    expect(names()).toHaveLength(3);
  });

  it("clockSetBack_stillDue", async () => {
    await open();
    await typeNote("Two rooms");
    vi.setSystemTime(new Date("2026-10-23T03:00:00Z"));
    await wait(5_000);
    expect(times()).toEqual([5_000]);
  });
});

describe("useAutosave: an answer that was lost (survey-checklist AS-14)", { timeout: 60_000 }, () => {
  it("answerLost_sameBodyAgain_thenTheNewerTextAtOnce", async () => {
    await open();
    server.replies = ["storedButLost"];
    await typeNote("A");
    await wait(6_000);
    await typeNote("AB");
    await wait(4_000);
    expect(times()).toEqual([5_000, 10_000, 10_000]);
    expect(server.sent[1].body).toEqual(server.sent[0].body);
    expect(noteSent(2)).toBe("AB");
    expect(server.sent[2].body.expectedVersion).toBe(2);
    expect(storedNote()).toBe("AB");
  });

  it("answerLost_otherGroupsPressed_theLostOneGoesFirst", async () => {
    await open();
    server.replies = ["lost"];
    await typeNote("Two rooms");
    await wait(5_000);
    await typeGeneral("Gate is red");
    await press(1);
    expect(names()).toEqual(["dimensions", "dimensions", "identification"]);
    expect(times()).toEqual([5_000, 5_000, 5_000]);
  });

  it.each(["aRemovedSpace", "aSubmit"])("answerLost_ofG2_thenACommand_theLostOneGoesFirst: %s", async (what) => {
    await open();
    server.replies = ["storedButLost"];
    await edit("parts", { [ROUTE]: plain("VALUE", "Front gate") });
    await wait(5_000);
    if (what === "aRemovedSpace") {
      await edit("identification", { [unitKey.space(P2)]: null });
      await press(1);
    } else {
      await act(async () => void page().submit());
      await flush();
    }
    expect(names()).toEqual(["parts", "parts", what === "aSubmit" ? "submission" : "identification"]);
    expect(server.sent[1].body).toEqual(server.sent[0].body);
    expect(server.view.groups?.parts?.version).toBe(2);
    expect(kept()).toBeNull();
    expect(draftOf("parts")).toBeNull();
    // The submit carries the version of the checklist after the lost save; the other one is stored on its own group's.
    if (what === "aSubmit") expect(server.sent[2].body.expectedVersion).toBe((server.view.version ?? 0) - 1);
    else expect(server.view.groups?.identification?.version).toBe(2);
    expect(server.mostOut).toBe(1);
  });

  it("answerLost_valuePutBack_isUnsavedUntilItWasSent", async () => {
    await open();
    server.replies = ["storedButLost"];
    await typeNote("A");
    await wait(6_000);
    await typeNote("");
    expect(draftOf("dimensions")).not.toBeNull();
    await wait(4_000);
    expect(names()).toHaveLength(3);
    expect(draftOf("dimensions")).toBeNull();
    expect(storedNote()).toBeNull();
  });

  it("answerLost_valuePutBack_aReadShowsTheSentOne_isStillUnsaved", async () => {
    await open();
    server.replies = ["storedButLost"];
    await typeNote("A");
    await wait(6_000);
    await typeNote("");
    await readNow();
    expect(note().value).toBe("");
    expect(draftOf("dimensions")).not.toBeNull();
    expect(conflictOf(3)).toBe(false);
    await wait(4_000);
    expect(storedNote()).toBeNull();
  });

  /** "A" is stored, but its answer was lost; it is put back, and someone else changes the other space of the group. */
  async function putBackAfterALostAnswer() {
    server.view = storedWith((content) => void Object.assign(content.dimensions.spaces?.[0] ?? {}, { layoutNote: "Old" }));
    await open();
    server.replies = ["storedButLost"];
    await typeNote("A");
    await wait(6_000);
    await typeNote("Old");
    const content = structuredClone(server.view.groups?.dimensions?.content) as { spaces: Json[] };
    content.spaces[1].layoutNote = "Theirs";
    server.view = changed(server.view, "dimensions", content, "Binh Leader");
  }

  it("answerLost_valuePutBack_thenRefusedAsStale_isComparedWithWhatIsStored", async () => {
    await putBackAfterALostAnswer();
    await wait(4_000);
    expect(names()).toHaveLength(2);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
    expect(region(3).getByText("Saved now: A")).toBeTruthy();
    expect(region(3).getByText("Yours: Old")).toBeTruthy();
  });

  it("answerLost_valuePutBack_thenRefusedAsStale_andTheReadFails_nothingIsDropped", async () => {
    await putBackAfterALostAnswer();
    server.readReply = "lost";
    await wait(4_000);
    expect(names()).toHaveLength(2);
    // Nobody knows yet what is stored: the save is still one without an answer.
    expect(kept()).not.toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(autosave("dimensions")).toMatchObject({ state: "network" });
    server.readReply = "ok";
    await wait(20_000);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
  });

  it.each(["CHECKLIST_TAKEOVER_REQUIRED", "CHECKLIST_READ_ONLY"])("answerLost_valuePutBack_thenRefused_%s_isComparedWithWhatIsStored", async (code) => {
    await putBackAfterALostAnswer();
    server.replies = [{ status: 409, body: { code } }];
    await wait(4_000);
    expect(names()).toHaveLength(2);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
  });

  it("answerLost_valuePutBack_thenRefused_andTheReadFails_nothingIsDropped", async () => {
    await putBackAfterALostAnswer();
    server.replies = [{ status: 409, body: { code: "CHECKLIST_TAKEOVER_REQUIRED" } }];
    server.readReply = "lost";
    await wait(4_000);
    expect(kept()).not.toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    server.readReply = "ok";
    await wait(20_000);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
  });

  it("answerLost_valuePutBack_thenForbidden_nothingIsSentBeforeAReadSucceeds", async () => {
    await putBackAfterALostAnswer();
    server.replies = [{ status: 403, body: { code: "ACCESS_DENIED" } }];
    server.readReply = "lost";
    await wait(600_000);
    expect(names()).toHaveLength(2);
    expect(kept()).not.toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    server.readReply = "ok";
    await readNow();
    await wait(10_000);
    expect(names()).toHaveLength(3);
    expect(server.sent[2].body).toEqual(server.sent[0].body);
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
  });

  /** From now on each repeat is refused, and the read after it answers 503. */
  async function refusedRepeats() {
    await putBackAfterALostAnswer();
    server.always = { status: 409, body: { code: "CHECKLIST_TAKEOVER_REQUIRED" } };
    server.readReply = { status: 503 };
  }

  it("refusedRepeat_outOfSight_oneTryThenNone", async () => {
    await refusedRepeats();
    await wait(24_000);
    expect(times()).toEqual([5_000, 10_000, 25_000]);
    await outOfSight();
    expect(names()).toHaveLength(4);
    await wait(300_000);
    expect(names()).toHaveLength(4);
    expect(kept()).not.toBeNull();
  });

  it("refusedRepeat_readsAnswer5xx_oneReadPerTry", async () => {
    await refusedRepeats();
    const reads = server.reads;
    await wait(594_000);
    const everyMinute = Array.from({ length: 9 }, (_, index) => 70_000 + index * 60_000);
    expect(times()).toEqual([5_000, 10_000, 25_000, ...everyMinute]);
    expect(server.reads - reads).toBe(names().length - 1);
    expect(kept()).not.toBeNull();
  });

  it.each(NOT_ACCEPTED)("answerLost_thenNotAccepted_%s_nothingStored_groupIsHeld", async (_status, reply, state) => {
    await open();
    server.replies = ["lost", reply];
    await typeNote("Two rooms");
    await wait(120_000);
    expect(times()).toEqual([5_000, 10_000]);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Two rooms" });
    expect(autosave("dimensions")?.state).toBe(state);
    expect(conflictOf(3)).toBe(false);
  });

  it.each(NOT_ACCEPTED)("answerLost_valuePutBack_thenNotAccepted_%s_isComparedWithWhatIsStored", async (_status, reply) => {
    await putBackAfterALostAnswer();
    server.replies = [reply];
    await wait(4_000);
    expect(names()).toHaveLength(2);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
    expect(region(3).getByText("Saved now: A")).toBeTruthy();
  });

  it("answerLost_valuePutBack_thenNotAccepted_andTheReadFails_nothingIsDropped", async () => {
    await putBackAfterALostAnswer();
    const [, , [, ineligible]] = NOT_ACCEPTED;
    server.replies = [ineligible, ineligible];
    server.readReply = "lost";
    await wait(4_000);
    expect(kept()).not.toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(autosave("dimensions")).toMatchObject({ state: "network" });
    server.readReply = "ok";
    await wait(20_000);
    expect(times()).toEqual([5_000, 10_000, 25_000]);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
  });

  it("answerLost_thenNotAccepted_otherContentStored_saveMineOnTopGoesByItself", async () => {
    await open();
    server.replies = ["lost", NOT_ACCEPTED[2][1]];
    await typeNote("Two rooms");
    await wait(6_000);
    otherSaves("Three rooms");
    await wait(24_000);
    expect(names()).toHaveLength(2);
    expect(conflictOf(3)).toBe(true);
    await press(3, "Save mine on top");
    await wait(5_000);
    expect(names()).toHaveLength(3);
    expect(storedNote()).toBe("Two rooms");
  });

  it("answerLost_pageLeft_thenNotAccepted_otherContentStored_saveMineOnTopGoesByItself", async () => {
    const { leave, back } = await open();
    server.replies = ["lost", NOT_ACCEPTED[2][1]];
    await typeNote("Two rooms");
    await wait(6_000);
    otherSaves("Three rooms");
    await leave();
    await wait(24_000);
    expect(names()).toHaveLength(2);
    await back();
    expect(conflictOf(3)).toBe(true);
    await press(3, "Save mine on top");
    await wait(5_000);
    expect(names()).toHaveLength(3);
    expect(storedNote()).toBe("Two rooms");
  });

  it("pressedSave_behindANotAcceptedRepeat_ofANewerGroup_isGivenUp", async () => {
    server.view = measuredByB();
    await open();
    server.replies = ["lost", NOT_ACCEPTED[2][1]];
    await typeNote("Two rooms");
    await wait(6_000);
    otherSaves("Three rooms");
    await edit("dimensions", { [AREA_1]: sourced("VALUE", 42, "MEASURED") });
    await press(3);
    expect(names()).toHaveLength(2);
    expect(correctionBox()).toBeNull();
    expect(conflictOf(3)).toBe(true);
    expect(Object.keys(draftOf("dimensions")?.edits ?? {}).sort()).toEqual([AREA_1, NOTE_1].sort());
  });

  it.each(NOT_ACCEPTED)("firstSend_notAccepted_%s_isNotReadFirst", async (_status, reply, state) => {
    await open();
    const reads = server.reads;
    server.readReply = "hold";
    server.replies = [reply];
    await typeNote("Two rooms");
    await wait(5_000);
    expect(server.reads).toBe(reads);
    expect(kept()).toBeNull();
    expect(autosave("dimensions")?.state).toBe(state);
  });

  it("saveOut_valueSetBackOnANewerScreen_compareViewShowsIt", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("Attic");
    await wait(5_000);
    // The save is stored, and someone else saves after it: a read shows theirs before the answer.
    const content = structuredClone(server.view.groups?.dimensions?.content) as { spaces: Json[] };
    content.spaces[0].layoutNote = "Attic";
    const stored = changed(server.view, "dimensions", content);
    server.view = stored;
    otherSaves("Cellar");
    await readNow();
    await typeNote("Attic room");
    await typeNote("Attic");
    await server.sent[0].end({ status: 200, body: stored });
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Attic" });
    expect(conflictOf(3)).toBe(true);
    expect(region(3).getByText("Saved now: Cellar")).toBeTruthy();
    expect(region(3).getByText("Yours: Attic")).toBeTruthy();
  });

  it("refusedAsStale_theReadNamesATime_nothingIsSentBefore", async () => {
    await open();
    server.replies = [STALE];
    server.readReply = { status: 429, retryAfter: 30 };
    await typeNote("Two rooms");
    await wait(25_000);
    expect(names()).toHaveLength(1);
    server.readReply = "ok";
    await wait(15_000);
    expect(storedNote()).toBe("Two rooms");
  });

  it("answerLost_valuePutBack_pageLeftAndOpenedAgain_isSent", async () => {
    const { leave, back } = await open();
    server.replies = ["storedButLost", "lost"];
    await typeNote("A");
    await wait(6_000);
    await typeNote("");
    await leave();
    expect(names()).toHaveLength(2);
    await back();
    await wait(5_000);
    expect(storedNote()).toBeNull();
    expect(draftOf("dimensions")).toBeNull();
  });

  it("answerLost_valuePutBack_theAnswerOfAnEarlierSaveOfAPageLeft_dropsNothing (SV-451)", async () => {
    const { mountAnew } = await open();
    server.replies = ["hold", refusal(), "lost"];
    await typeNote("A");
    await wait(5_000);
    // The page opened anew sends "A" once more: refused, and nothing is stored yet.
    await mountAnew();
    await wait(6_000);
    expect(kept()).toBeNull();
    await typeNote("B");
    await wait(5_000);
    expect(names()).toHaveLength(3);
    expect(kept()?.group).toBe("dimensions");
    await typeNote("");
    // Now the server takes the first "A", which only the page that was left waits for.
    await server.sent[0].end();
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: null });
    await wait(10_000);
    expect(storedNote()).toBe("A");
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: null });
    expect(conflictOf(3)).toBe(true);
    expect(region(3).getByText("Saved now: A")).toBeTruthy();
  });

  it("answerLost_sentTextTypedAgain_isStored", async () => {
    await open();
    server.replies = ["lost"];
    await typeNote("A");
    await wait(6_000);
    await typeNote("AB");
    await typeNote("A");
    await wait(30_000);
    expect(names()).toHaveLength(2);
    expect(storedNote()).toBe("A");
    expect(draftOf("dimensions")).toBeNull();
  });

  it("answerLost_pageLeftAndOpenedAgain_itGoesFirst_noConflict", async () => {
    const { leave, back } = await open();
    server.replies = ["storedButLost", "lost"];
    await typeNote("Two rooms");
    await wait(6_000);
    await typeGeneral("Gate is red");
    await leave();
    server.sent = [];
    await back();
    await wait(5_000);
    expect(names()).toEqual(["dimensions", "identification"]);
    expect(conflictOf(3)).toBe(false);
    expect(draftOf("dimensions")).toBeNull();
  });

  it("correctionSent_answerLost_sameCorrectionAgain_boxStaysShut", async () => {
    server.view = measuredByB();
    await open();
    await edit("dimensions", { [AREA_1]: sourced("VALUE", 35, "MEASURED") });
    await press(3);
    const box = within(correctionBox() as HTMLElement);
    const fill = (label: RegExp, value: string) => fireEvent.change(box.getByLabelText(label), { target: { value } });
    fill(/^Reason for the correction/, "Measured again");
    fill(/^Date of the basis/, "2026-10-23");
    fill(/^Basis/, "Laser meter on site");
    server.replies = ["lost"];
    await press(3, "Save with the correction");
    expect(correctionBox()).toBeNull();
    await wait(5_000);
    expect(names()).toEqual(["dimensions", "dimensions"]);
    expect(server.sent[1].body.correction).toMatchObject({ reason: "Measured again" });
    expect(server.sent[1].body).toEqual(server.sent[0].body);
    expect(correctionBox()).toBeNull();
    expect(draftOf("dimensions")).toBeNull();
  });

  it("three5xx_versionUnchanged_groupIsHeld_othersGo", async () => {
    await open();
    server.replies = [{ status: 500 }, { status: 502 }, { status: 503 }];
    await typeNote("Two rooms");
    await wait(6_000);
    await typeGeneral("Gate is red");
    const reads = server.reads;
    await wait(120_000);
    expect(names()).toEqual(["dimensions", "dimensions", "dimensions", "identification"]);
    expect(times()).toEqual([5_000, 10_000, 25_000, 25_000]);
    expect(server.reads).toBe(reads + 1);
    expect(autosave("dimensions")?.state).toBe("refused");
    expect(kept()).toBeNull();
    expect(note().value).toBe("Two rooms");
  });

  it("three5xx_valuePutBack_nothingIsUnsaved", async () => {
    await open();
    server.replies = [{ status: 500 }, { status: 500 }, { status: 500 }];
    await typeNote("Two rooms");
    await wait(6_000);
    await typeNote("");
    expect(draftOf("dimensions")).not.toBeNull();
    await wait(40_000);
    expect(names()).toHaveLength(3);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")).toBeNull();
  });

  it("three5xx_bodyStored_isSaved", async () => {
    await open();
    server.replies = [{ status: 500 }, { status: 500 }, { status: 500, stores: true }];
    await typeNote("Two rooms");
    await wait(25_000);
    expect(names()).toHaveLength(3);
    expect(kept()).toBeNull();
    expect(draftOf("dimensions")).toBeNull();
    expect(statusOf(3)).toMatch(/^Saved /);
  });

  it("three5xx_otherContent_showsBoth", async () => {
    await open();
    server.replies = [{ status: 500 }, { status: 500 }, { status: 500 }];
    await typeNote("Two rooms");
    await wait(20_000);
    otherSaves("Three rooms");
    await wait(40_000);
    expect(names()).toHaveLength(3);
    expect(kept()).toBeNull();
    expect(conflictOf(3)).toBe(true);
    expect(note().value).toBe("Two rooms");
  });

  it("three5xx_readFailsToo_triesGoOn", async () => {
    await open();
    server.always = { status: 500 };
    server.readReply = "lost";
    await typeNote("Two rooms");
    await wait(30_000);
    expect(times()).toEqual([5_000, 10_000, 25_000]);
    expect(kept()).not.toBeNull();
    server.readReply = "ok";
    await wait(40_000);
    expect(times()).toEqual([5_000, 10_000, 25_000, 70_000]);
    expect(kept()).toBeNull();
    expect(autosave("dimensions")?.state).toBe("refused");
  });
});

describe("useAutosave: a refusal (survey-checklist AS-15)", { timeout: 60_000 }, () => {
  it("refusedPath_othersGoOnceMore_noMarkNoFocus", async () => {
    await open();
    server.replies = [refusal("content.spaces.1.layoutNote")];
    generalNote().focus();
    await typeNote("Two rooms");
    await typeNote("Attic", 1);
    await wait(5_000);
    expect(times()).toEqual([5_000, 5_000]);
    expect([noteSent(1, 0), noteSent(1, 1)]).toEqual(["Two rooms", null]);
    expect(document.querySelectorAll("[aria-invalid=true]")).toHaveLength(0);
    expect(document.activeElement).toBe(generalNote());
    expect(autosave("dimensions")).toEqual({ state: "waiting", held: { reason: "group", count: 1 } });
    await wait(60_000);
    expect(names()).toHaveLength(2);
    expect(Object.keys(draftOf("dimensions")?.edits ?? {})).toEqual([NOTE_2]);
  });

  it("refusedTwice_groupIsHeld", async () => {
    await open();
    server.replies = [refusal("content.spaces.1.layoutNote"), refusal("content.spaces.0.layoutNote")];
    await typeNote("Two rooms");
    await typeNote("Attic", 1);
    await wait(60_000);
    expect(names()).toHaveLength(2);
    expect(autosave("dimensions")).toMatchObject({ state: "waiting", held: { reason: "group" } });
  });

  it("refused413_saysNotAccepted_untilAnEdit", async () => {
    await open();
    server.replies = [{ status: 413 }];
    await typeNote("Two rooms");
    await wait(60_000);
    expect(names()).toHaveLength(1);
    expect(autosave("dimensions")?.state).toBe("refused");
    await typeNote("Two small rooms");
    expect(autosave("dimensions")?.state).not.toBe("refused");
    await wait(5_000);
    expect(names()).toHaveLength(2);
    expect(storedNote()).toBe("Two small rooms");
  });

  it("refused403_isNotRepeated_andThePageReads", async () => {
    await open();
    const reads = server.reads;
    server.replies = [{ status: 403, body: { code: "ACCESS_DENIED" } }];
    await typeNote("Two rooms");
    await wait(60_000);
    expect(names()).toHaveLength(1);
    expect(server.reads).toBe(reads + 1);
    expect(note().value).toBe("Two rooms");
  });

  it("valuePutBackDuringARefusedSave_nothingIsUnsaved", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("A");
    await wait(5_000);
    await typeNote("");
    expect(draftOf("dimensions")).not.toBeNull();
    await server.sent[0].end({ status: 413 });
    expect(draftOf("dimensions")).toBeNull();
    await wait(30_000);
    expect(names()).toHaveLength(1);
  });
});

describe("useAutosave: submit, sign-out and another page (survey-checklist AS-16, AS-20, AS-24)", { timeout: 60_000 }, () => {
  it("submitOnItsWay_noAutomaticSaveStarts", async () => {
    await open();
    server.replies = ["hold"];
    await act(async () => void page().submit());
    await flush();
    await edit("dimensions", { [NOTE_1]: "Two rooms" });
    await wait(10_000);
    await outOfSight();
    expect(names()).toEqual(["submission"]);
    await server.sent[0].end({ status: 409, body: { code: "CHECKLIST_NOT_READY", errors: [] } });
    expect(names()).toEqual(["submission", "dimensions"]);
  });

  describe("theSubmitDialogIsOpen_whatItCallsUnsaved_staysSo (survey-checklist AS-D11)", () => {
    const submitTexts = en.OwnerLeads.checklist.submit;
    const dialog = () => screen.queryByRole("dialog");
    const inDialog = (name: string) => within(dialog() as HTMLElement).getByRole<HTMLButtonElement>("button", { name });
    const warning = () => screen.queryByText(submitTexts.dialog.unsaved);
    const pressSubmit = () => acted(() => void fireEvent.click(screen.getByRole("button", { name: submitTexts.button })));
    /** The dialog is open, with a text of G1 that was typed `ms` before the last answer the page waited for. */
    const openWithLateText = async (ms = 0) => {
      server.view = { ...VIEW, readiness: { ...VIEW.readiness, submissionAvailable: true } } as ChecklistView;
      HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        this.open = true;
      };
      HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
        this.open = false;
      };
      const shown = await open();
      server.replies = ["hold"];
      await typeNote("Two rooms");
      await pressSubmit();
      await typeGeneral("Late");
      await wait(ms);
      expect(dialog()).toBeNull();
      await server.sent[0].end();
      expect(warning()).not.toBeNull();
      return shown;
    };

    it.each([0, 10_000])("nothingGoesByItself_andTheRecordDoesNotHoldIt: typed %i ms before", async (ms) => {
      await openWithLateText(ms);
      await wait(60_000);
      expect(names()).toEqual(["dimensions"]);
      expect(warning()).not.toBeNull();
      await acted(() => void fireEvent.click(inDialog(submitTexts.dialog.confirm)));
      expect(names()).toEqual(["dimensions", "submission"]);
    });

    it("closed_theTextGoesByItself", async () => {
      await openWithLateText();
      await wait(10_000);
      await acted(() => void fireEvent.click(within(dialog() as HTMLElement).getAllByRole("button", { name: submitTexts.dialog.cancel })[0]));
      expect(dialog()).toBeNull();
      expect(names()).toEqual(["dimensions", "identification"]);
    });

    it("anotherTabOfThePage_nothingIsHeldAnyMore", async () => {
      const { tab } = await openWithLateText();
      await tab("preview");
      await tab("edit");
      expect(dialog()).toBeNull();
      await typeNote("Three rooms");
      await wait(20_000);
      expect(storedNote()).toBe("Three rooms");
    });

    it("outOfSight_theTextGoes_andTheDialogWaitsForTheAnswer", async () => {
      await openWithLateText();
      server.replies = ["hold"];
      await outOfSight();
      await inSight();
      expect(names()).toEqual(["dimensions", "identification"]);
      expect(warning()).toBeNull();
      expect(inDialog(submitTexts.dialog.confirm).disabled).toBe(true);
      await server.sent[1].end();
      expect(warning()).toBeNull();
      expect(inDialog(submitTexts.dialog.confirm).disabled).toBe(false);
    });

    it("outOfSight_noAnswer_theDialogClosesAndSaysWhy", async () => {
      await openWithLateText();
      server.replies = ["lost"];
      await outOfSight();
      expect(dialog()).toBeNull();
      const text = () => within(screen.getByRole("region", { name: submitTexts.title })).queryByText(/^Not saved yet/);
      expect(text()).not.toBeNull();
      await inSight();
      await wait(10_000);
      expect(names()).toEqual(["dimensions", "identification", "identification"]);
      expect(text()).toBeNull();
    });

    it("theNetworkIsBackWhileTheDialogIsOpen_outOfSightStillOnlyOneTry (AS-D7)", async () => {
      await openWithLateText();
      await online();
      server.always = "lost";
      await outOfSight();
      await wait(30_000);
      expect(names()).toEqual(["dimensions", "identification"]);
    });

    it("outOfSight_theAnswerClosesTheGate_theDialogCloses", async () => {
      await openWithLateText();
      server.replies = ["hold"];
      await outOfSight();
      await inSight();
      server.view = {
        ...server.view,
        readiness: { ...VIEW.readiness, submissionAvailable: false, submissionUnavailableReason: "MISSING_ITEMS" },
      } as ChecklistView;
      await server.sent[1].end();
      expect(dialog()).toBeNull();
      expect(screen.queryByRole("button", { name: submitTexts.button })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: submitTexts.title }));
    });
  });

  it("sendReady_duringALeavingRun_waitsForOneMoreRound", async () => {
    await open();
    server.replies = ["hold", "hold"];
    await typeNote("A");
    await act(async () => page().autosave.leaving());
    await flush();
    await typeNote("AB");
    let ended: Awaited<ReturnType<ChecklistController["autosave"]["sendReady"]>> | null = null;
    await act(async () => void page().autosave.sendReady().then((result) => (ended = result)));
    await server.sent[0].end();
    expect(noteSent(1)).toBe("AB");
    expect(ended).toBeNull();
    await server.sent[1].end();
    expect(ended).toMatchObject({ kind: "sent", view: { groups: { dimensions: { version: 3 } } } });
  });

  it("sendReady_noAnswer_saysSo", async () => {
    await open();
    server.always = "lost";
    await typeNote("Two rooms");
    let ended: unknown = null;
    await act(async () => void page().autosave.sendReady().then((result) => (ended = result)));
    await flush();
    expect(ended).toEqual({ kind: "no-answer", reason: "network" });
  });

  it.each([
    ["submitted", () => page().submit().then(() => undefined)],
    ["signedOut", async () => tabDrafts.resetFor(null)],
    [
      "leadGone",
      async () => {
        server.readReply = { status: 404 };
        await page().reload();
      },
    ],
  ] as const)("afterSubmitSignOutOr404_nothingIsSent: %s", async (_name, end) => {
    await open();
    await typeNote("Two rooms");
    await act(async () => void end());
    await flush();
    await wait(30_000);
    expect(names().filter((name) => name !== "submission")).toEqual([]);
    expect(draftOf("dimensions")).toBeNull();
  });

  it("readOnlyPage_sendsNothing_andForgetsTheKeptSave", async () => {
    await open();
    server.replies = ["lost"];
    await typeNote("Two rooms");
    await wait(6_000);
    server.view = { ...server.view, version: 2, editable: false, readOnlyReason: "NOT_ASSIGNEE" } as ChecklistView;
    await readNow();
    expect(kept()).toBeNull();
    await outOfSight();
    await inSight();
    await wait(60_000);
    expect(names()).toHaveLength(1);
  });

  it.each(["atTheLeavingMoment", "betweenTwoGroupsOfARun"])("anotherUserSignsIn_leavingRunSendsNothing: %s", async (when) => {
    // The page is loaded again after another sign-in; jsdom only says that it cannot.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await open();
    await typeNote("Two rooms");
    await typeGeneral("Gate is red");
    if (when === "betweenTwoGroupsOfARun") {
      server.replies = ["hold"];
      await outOfSight();
      expect(names()).toHaveLength(1);
    }
    const before = names().length;
    await otherUserSignsIn();
    if (before === 1) await server.sent[0].end();
    server.releaseRefresh();
    await flush();
    expect(names()).toHaveLength(before);
  });

  it("pageMountedAnew_whileTheOldRunIsOut_showsTheStoredText_noConflict", async () => {
    const { mountAnew } = await open();
    server.replies = ["hold", "hold"];
    await typeNote("A");
    await wait(5_000);
    await mountAnew();
    await typeNote("AB");
    await server.sent[0].end();
    expect(note().value).toBe("AB");
    expect(conflictOf(3)).toBe(false);
    expect(page().view.groups?.dimensions?.version).toBe(2);
    for (const each of server.sent.slice(1)) await each.end();
    await wait(25_000);
    expect(storedNote()).toBe("AB");
    expect(conflictOf(3)).toBe(false);
  });

  it("pageMountedAnew_answerBeforeItsFirstRead_readsAgain", async () => {
    const { mountAnew } = await open();
    server.replies = ["hold"];
    await typeNote("A");
    await wait(5_000);
    server.readReply = "hold";
    await mountAnew();
    server.readReply = "ok";
    await server.sent[0].end();
    // The first read was answered before the save was stored.
    await releaseReads();
    expect(page().view.groups?.dimensions?.version).toBe(2);
    expect(note().value).toBe("A");
    expect(conflictOf(3)).toBe(false);
  });

  it("pageMountedAnew_showsTheStored_takesTheAnswerOfTheOldRun_beforeItReadsAgain", async () => {
    const { mountAnew } = await open();
    // The page that is open now sends the save once more; that one has no answer either.
    server.replies = ["hold", "hold"];
    await typeNote("A");
    await wait(5_000);
    await mountAnew();
    server.readReply = "hold";
    await server.sent[0].end();
    // The read that follows has no answer yet: draft and screen are of one version all the same.
    expect(page().view.groups?.dimensions?.version).toBe(2);
    expect(draftOf("dimensions")).toBeNull();
    expect(note().value).toBe("A");
    await typeNote("AB");
    expect(draftOf("dimensions")?.version).toBe(2);
    server.readReply = "ok";
    await releaseReads();
    expect(conflictOf(3)).toBe(false);
  });

  /** Edits in G3 and G4, and a save out that removes P2; `answer` ends it as the server does. */
  async function withP2Removed() {
    const heard = { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Told in the office" };
    const rules = sourced("VALUE", "No smoking", "OWNER_STATED", heard);
    server.view = storedWith((content) => void Object.assign(content.terms.common ?? {}, { houseRules: { ...rules, meta: ownerMeta(B, "2026-10-20", B) } }));
    const opened = await open();
    await typeNote("Two rooms");
    await typeNote("Bath", 1);
    await edit("terms", { [unitKey.commonTerm("houseRules")]: { ...rules, relayBasis: "Her message" } });
    await edit("identification", { [unitKey.space(P2)]: null });
    server.replies = ["hold", "hold"];
    await press(1);
    // A G1 save that removes a space makes a new version of the groups that knew it, all with its own time.
    const moved = { version: 2, updatedAt: "2026-10-23T05:00:01Z" };
    const groups = Object.fromEntries(Object.entries(server.view.groups ?? {}).map(([name, entry]) => [name, { ...entry, ...moved }]));
    const content = structuredClone(server.view.groups?.identification?.content) as { spaces: Json[] };
    content.spaces = content.spaces.filter(({ spaceId }) => spaceId === P1);
    const removed = { ...server.view, version: 2, groups: { ...groups, identification: { ...groups.identification, content } } };
    const answer = () => {
      server.view = removed as ChecklistView;
      return server.sent[0].end({ status: 200, body: removed });
    };
    return { ...opened, answer };
  }

  it("pageMountedAnew_takesAnAnswerThatMovedTheDraftsOfOtherGroups", async () => {
    const { mountAnew, answer } = await withP2Removed();
    await mountAnew();
    server.readReply = "hold";
    await answer();
    expect(draftOf("dimensions")).toEqual({ version: 2, edits: { [NOTE_1]: "Two rooms" }, created: [] });
    expect(page().view.groups?.dimensions?.version).toBe(2);
    expect(conflictOf(3)).toBe(false);
    // What went with the space is named here; a text about the owner does not outlive the page it was typed on (W16-45).
    expect(draftOf("terms")).toBeNull();
    expect(page().notKept).toEqual({ dimensions: [{ key: NOTE_2, spaceId: P2 }] });
  });

  it("answerWhileThePageIsHidden_namesWhatWentWithTheSpace_notTheTextAboutTheOwner", async () => {
    const { leave, back, answer } = await withP2Removed();
    await leave();
    await answer();
    await back();
    expect(page().notKept.dimensions).toEqual([{ key: NOTE_2, spaceId: P2 }]);
    expect(page().notKept.terms).toBeUndefined();
  });

  describe("the answer to the save of a page that was left, on one that may not show the checklist (SV-158)", () => {
    const panel = () => screen.queryByRole("region", { name: /^G3 / });
    async function leftWithASave() {
      const opened = await open();
      server.replies = ["hold", "hold"];
      await typeNote("Two rooms");
      await wait(5_000);
      return opened;
    }

    it("readRefused_showsNothing_andSendsNothing", async () => {
      const { mountAnew } = await leftWithASave();
      server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
      await mountAnew();
      server.readReply = "hold";
      await server.sent[0].end();
      expect(screen.getByText(en.Session.forbiddenNotice)).toBeTruthy();
      expect(panel()).toBeNull();
      await outOfSight();
      expect(names()).toHaveLength(1);
    });

    it("commandRefused_staysReadOnly", async () => {
      const { mountAnew } = await leftWithASave();
      await mountAnew();
      server.readReply = "hold";
      await act(async () => void page().fail({ kind: "forbidden" }, "lead"));
      await server.sent[0].end();
      expect(page().view.groups?.dimensions?.version).toBe(2);
      expect(page().view.editable).toBe(false);
    });

    it("hidden_showsNothingUntilTheReadOnReturn", async () => {
      const { mountAnew, leave, back } = await leftWithASave();
      await mountAnew();
      await leave();
      await server.sent[0].end();
      server.readReply = "hold";
      await back();
      expect(panel()).toBeNull();
      server.readReply = "ok";
      await releaseReads();
      expect(panel()).not.toBeNull();
    });
  });

  it.each(["theOpenPage", "aPageMountedAnew"])("lateRead_sentBeforeTheSave_neverShowsTheOlderText: %s", async (which) => {
    const { mountAnew } = await open();
    server.replies = ["hold", "hold"];
    await typeNote("A");
    await wait(5_000);
    if (which === "aPageMountedAnew") await mountAnew();
    server.readReply = "hold";
    await readNow();
    await server.sent[0].end();
    server.readReply = "ok";
    await releaseReads();
    expect(page().view.groups?.dimensions?.version).toBe(2);
    expect(note().value).toBe("A");
    expect(conflictOf(3)).toBe(false);
  });

  describe("the save of a page that was left is stored after the new page ended it (SV-451)", () => {
    /** The save is out twice: from the page that was left, and once more from the new one. */
    async function sentTwice() {
      const opened = await open();
      server.replies = ["hold", "hold"];
      await typeNote("Two rooms");
      await wait(5_000);
      await opened.mountAnew();
      expect(names()).toEqual(["dimensions", "dimensions"]);
      return opened;
    }

    it("theRepeatWasRefused_theScreenReadsWhatIsStoredNow", async () => {
      await sentTwice();
      await server.sent[1].end(refusal("content.spaces.0.layoutNote"));
      expect([kept(), page().view.groups?.dimensions?.version]).toEqual([null, 1]);
      const reads = server.reads;
      await server.sent[0].end();
      expect([storedNote(), server.reads]).toEqual(["Two rooms", reads + 1]);
      expect(page().view.groups?.dimensions?.version).toBe(2);
      expect(conflictOf(3)).toBe(false);
    });

    it("theRepeatWasRefused_whatWasTypedSince_staysForThePersonToCompare", async () => {
      await sentTwice();
      await server.sent[1].end(refusal("content.spaces.0.layoutNote"));
      await typeNote("Three rooms");
      await server.sent[0].end();
      expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Three rooms" });
      expect(conflictOf(3)).toBe(true);
    });

    it("theChecklistIsRefusedMeanwhile_nothingIsRead", async () => {
      await sentTwice();
      await server.sent[1].end(refusal("content.spaces.0.layoutNote"));
      server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
      await readNow();
      const reads = server.reads;
      await server.sent[0].end();
      expect(server.reads).toBe(reads);
    });

    it("theRepeatWasAnswered_nothingIsReadOnceMore", async () => {
      await sentTwice();
      await server.sent[1].end();
      const reads = server.reads;
      await server.sent[0].end();
      expect([server.reads, page().view.groups?.dimensions?.version]).toEqual([reads, 2]);
    });

    it("theLeadIsGoneMeanwhile_nothingIsRead", async () => {
      await sentTwice();
      await server.sent[1].end({ status: 404 });
      const reads = server.reads;
      await server.sent[0].end();
      expect([server.reads, router.replace.mock.calls.length]).toEqual([reads, 1]);
    });
  });

  it("pageMountedAnew_theOldRunIsRefused_anEditLikeTheOldPagesText_stays", async () => {
    server.view = storedWith((content) => void Object.assign(content.dimensions.spaces?.[0] ?? {}, { layoutNote: "Old" }));
    const { mountAnew } = await open();
    server.replies = ["hold", "hold"];
    await typeNote("A");
    await wait(5_000);
    otherSaves("Theirs");
    await mountAnew();
    expect(page().view.groups?.dimensions?.version).toBe(2);
    await typeNote("Old");
    await server.sent[0].end(refusal("content.spaces.0.layoutNote"));
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Old" });
    expect(conflictOf(3)).toBe(true);
  });

  it("readOnlyPage_otherEditsWait_nothingLeavesWhenTheKeptSaveIsForgotten", async () => {
    await open();
    server.replies = ["lost"];
    await typeNote("Two rooms");
    await wait(5_000);
    await typeGeneral("Gate is red");
    server.view = { ...server.view, version: 2, editable: false, readOnlyReason: "NOT_ASSIGNEE" } as ChecklistView;
    await readNow();
    await wait(30_000);
    expect(kept()).toBeNull();
    expect(names()).toEqual(["dimensions"]);
  });

  it("pageMountedAnew_beforeItsFirstRead_theOldPageStillSendsTheRest", async () => {
    const { mountAnew } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await typeGeneral("Gate is red");
    server.readReply = "hold";
    await mountAnew();
    expect(names()).toEqual(["identification"]);
    await server.sent[0].end();
    expect(names()).toEqual(["identification", "dimensions"]);
  });

  it("signOut_leavingRunSendsNothing_andALateAnswerWritesNothing", async () => {
    // The page is loaded again after the sign-out; jsdom only says that it cannot.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await typeGeneral("Gate is red");
    await outOfSight();
    expect(names()).toEqual(["identification"]);
    document.cookie = "sv_signed_in=; path=/; max-age=0";
    await acted(() => void window.dispatchEvent(new Event("focus")));
    await server.sent[0].end();
    await wait(30_000);
    expect(names()).toEqual(["identification"]);
    expect([draftOf("identification"), draftOf("dimensions"), kept()]).toEqual([null, null, null]);
  });

  it("pageLeft_itsSaveAnswered404_dropsTheEdits_andMovesNobody", async () => {
    const { leave } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await leave();
    expect(names()).toEqual(["dimensions"]);
    await server.sent[0].end({ status: 404 });
    expect([draftOf("dimensions"), kept()]).toEqual([null, null]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("pageLeft_itsSaveRefusedAsStale_theRead404_dropsTheEdits_andMovesNobody", async () => {
    const { leave } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await leave();
    server.readReply = { status: 404 };
    await server.sent[0].end(STALE);
    expect([draftOf("dimensions"), kept()]).toEqual([null, null]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("pageLeft_itsSaveRefusedAsStale_theRead403_nothingIsSentBeforeAReadSucceeds", async () => {
    const { leave, back } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await leave();
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
    await server.sent[0].end(STALE);
    server.readReply = "hold";
    await back();
    await outOfSight();
    expect(names()).toHaveLength(1);
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Two rooms" });
  });

  it.each([
    [403, { [NOTE_1]: "Two rooms" }],
    [404, undefined],
  ])("pageOpenedAnew_itsReadRefusedWith%s_theOldPageSendsNothingMore", async (status, left) => {
    const { mountAnew } = await open();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status, body: { code: "X" } };
    await mountAnew();
    // The page that was left sends what was typed, one group after the other; the new one was refused meanwhile.
    expect(names()).toEqual(["identification"]);
    await server.sent[0].end();
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
    expect(draftOf("dimensions")?.edits).toEqual(left);
  });

  it.each([
    ["submit", 403],
    ["submit", 404],
    ["takeOver", 403],
    ["takeOver", 404],
    ["decide", 403],
  ] as const)("pageOpenedAnew_aCommandWaitsOnTheOldPage_%s_isNotSentAfterARead%s", async (command, status) => {
    const { mountAnew } = await open();
    await typeNote("Two rooms");
    server.replies = ["hold"];
    await wait(5_000);
    const old = page();
    const ended = vi.fn();
    const give = { submit: () => old.submit(), takeOver: () => old.takeOver(TAKEOVER), decide: () => old.decide({ expectedVersion: 1, outcome: "PASSED", rejectedEvidence: [] }) };
    void give[command]().then(ended);
    server.readReply = { status, body: { code: "X" } };
    await mountAnew();
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions"]);
    expect(ended).toHaveBeenCalledWith({ kind: "failed", error: { kind: "forbidden" } });
  });

  it("pageStoppedByAnotherOne_shownAgain_aCommandThatWaits_isNotSentEither", async () => {
    const { mountAbove, backBelow } = await open();
    await typeNote("Two rooms");
    server.replies = ["hold"];
    await wait(5_000);
    void page().takeOver(TAKEOVER);
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
    await mountAbove();
    server.readReply = "hold";
    await backBelow();
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions"]);
  });

  it.each(["hidden", "shownAgain"])("pageLeft_aSubmitThatWaits_carriesTheVersionAfterTheSave: %s", async (then) => {
    const { leave, back } = await open();
    server.replies = ["hold", "hold"];
    await typeNote("Two rooms");
    await wait(5_000);
    void page().submit();
    await leave();
    server.readReply = "hold";
    if (then === "shownAgain") await back();
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions", "submission"]);
    expect(server.view.version).toBe((VIEW.version ?? 0) + 1);
    expect(server.sent[1].body.expectedVersion).toBe(server.view.version);
  });

  it("pageOnScreen_aCallRefusedAndThenReadable_aCommandThatWaits_isStillSent", async () => {
    await open();
    await typeNote("Two rooms");
    server.replies = ["hold"];
    await wait(5_000);
    void page().submit();
    await acted(() => void page().fail({ kind: "forbidden" }, "lead"));
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions", "submission"]);
  });

  it("pageOpenedAnew_underTheAddressOfAnotherLead_itsRead404_aNoteAloneGoesToo", async () => {
    const { mountAnew } = await open();
    const key = { userId: A, leadId: KEY.leadId, form: "activity" } as const;
    tabDrafts.set(key, "typed");
    server.readReply = { status: 404, body: { code: "X" } };
    await mountAnew("ADDRESS");
    expect(tabDrafts.get(key)).toBeUndefined();
  });

  it("pageOpenedAnew_readable_aCommandThatWaitsOnTheOldPage_isStillSent", async () => {
    const { mountAnew } = await open();
    await typeNote("Two rooms");
    // The new page sends the save once more, as it has no answer yet.
    server.replies = ["hold", "hold"];
    await wait(5_000);
    void page().takeOver(TAKEOVER);
    await mountAnew();
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions", "dimensions", "takeovers"]);
  });

  it.each(["staysOpen", "isLeftToo", "isLeftForTheOldOne"])("pageOpenedAnew_aSubmitThatWaitsOnTheOldPage_isNotSent_theNewPage_%s", async (then) => {
    const { mountAbove, backBelow, leave } = await open();
    await typeNote("Two rooms");
    server.replies = ["hold", "hold", "hold"];
    await wait(5_000);
    const submitted = page().submit();
    await mountAbove();
    await typeNote("Three rooms");
    if (then === "isLeftToo") await leave();
    if (then === "isLeftForTheOldOne") await backBelow();
    await server.sent[0].end();
    expect(names()).not.toContain("submission");
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Three rooms" });
    // Nothing is said on screen: the panel that asked is gone, and the page shows a draft that can be submitted.
    expect(await submitted).toEqual({ kind: "failed", error: { kind: "stale" } });
  });

  it("pageOpenedAnew_beforeItsFirstRead_aSubmitThatWaitsOnTheOldPage_isNotSentEither", async () => {
    const { mountAnew } = await open();
    await typeNote("Two rooms");
    server.replies = ["hold"];
    await wait(5_000);
    void page().submit();
    server.readReply = "hold";
    await mountAnew();
    await server.sent[0].end();
    expect(names()).toEqual(["dimensions"]);
  });

  it("pageOpenedAnew_whileASubmitIsOnItsWay_showsWhatWasSubmitted", async () => {
    const { mountAnew } = await open();
    server.replies = ["hold"];
    await acted(() => void page().submit());
    await mountAnew();
    expect(page().view.status).toBe("DRAFT");
    await server.sent[0].end();
    expect(names()).toEqual(["submission"]);
    expect(page().view.status).toBe("SUBMITTED");
  });

  const NOT_READY: Reply = { status: 409, body: { code: "CHECKLIST_NOT_READY", errors: [] } };
  it.each([
    ["taken", "ok", "SUBMITTED"],
    ["takenAndTheAnswerLost", "storedButLost", "SUBMITTED"],
    ["refused", NOT_READY, "DRAFT"],
    ["lost", "lost", "DRAFT"],
  ] as [string, Reply, string][])("pageOpenedAnew_whileASubmitIsOnItsWay_nothingIsTypedBeforeItKnowsTheEnd: %s", async (_name, reply, status) => {
    const { mountAnew } = await open();
    server.replies = ["hold"];
    await acted(() => void page().submit());
    await mountAnew();
    // What was typed here would go with the submit, which does not hold it.
    expect(note().matches(":disabled")).toBe(true);
    expect(region(3).getByText(en.OwnerLeads.checklist.panel.locked)).toBeTruthy();
    server.readReply = "hold";
    await server.sent[0].end(reply);
    expect(note().matches(":disabled")).toBe(true);
    // The page that was left reads first after a refusal, then the one on screen.
    server.readReply = "ok";
    await releaseReads();
    expect(page().view.status).toBe(status);
    expect(page().locks.all).toBe(false);
    expect(names()).toEqual(["submission"]);
    if (status === "SUBMITTED") return;
    expect(note().matches(":disabled")).toBe(false);
    await typeNote("Three rooms");
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Three rooms" });
    await wait(5_000);
    expect(names()).toEqual(["submission", "dimensions"]);
    expect(storedNote()).toBe("Three rooms");
  });

  it.each(["staysOpen", "isLeft"])("pageOpenedAnew_whileASubmitIsOnItsWay_whatWasUnsavedBefore_waitsForItsEnd: thePage_%s", async (then) => {
    const { mountAnew, leave } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await acted(() => void page().submit());
    await mountAnew();
    if (then === "isLeft") await leave();
    await wait(10_000);
    // The person was told that this text is not part of the submitted record.
    expect(names()).toEqual(["submission"]);
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Two rooms" });
    await server.sent[0].end(NOT_READY);
    await wait(5_000);
    expect(names()).toEqual(["submission", "dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it("pageOpenedAnew_whileASubmitIsOnItsWay_theReadAfterItFails_theFieldsOpenAgain", async () => {
    const { mountAnew } = await open();
    server.replies = ["hold"];
    await acted(() => void page().submit());
    await mountAnew();
    server.readReply = "lost";
    await server.sent[0].end(NOT_READY);
    expect(note().matches(":disabled")).toBe(false);
  });

  it.each(["isOnItsWay", "waits"])("pageLeftAndShownAgain_whileItsSubmit_%s_nothingIsTypedBeforeTheAnswer", async (submit) => {
    const { leave, back } = await open();
    server.replies = ["hold", "hold"];
    if (submit === "waits") {
      await typeNote("Two rooms");
      await wait(5_000);
    }
    await acted(() => void page().submit());
    await leave();
    await back();
    expect(note().matches(":disabled")).toBe(true);
    if (submit === "waits") await server.sent[0].end();
    expect(names().at(-1)).toBe("submission");
    expect(note().matches(":disabled")).toBe(true);
    await server.sent.at(-1)?.end(NOT_READY);
    expect(note().matches(":disabled")).toBe(false);
  });

  it.each(["isLeftAndShownAgain", "staysOnScreen"])("submitTaken_itsAnswerLost_nothingIsTypedBeforeThePageKnows: thePage_%s", async (then) => {
    const { leave, back } = await open();
    server.replies = ["hold"];
    await acted(() => void page().submit());
    if (then === "isLeftAndShownAgain") {
      await leave();
      await back();
    }
    server.readReply = "hold";
    await server.sent[0].end("storedButLost");
    expect(note().matches(":disabled")).toBe(true);
    await releaseReads();
    expect(page().view.status).toBe("SUBMITTED");
  });

  it("submitTaken_itsAnswerLost_whatWasUnsavedBefore_waitsForTheRead", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await acted(() => void page().submit());
    await wait(10_000);
    server.readReply = "hold";
    await server.sent[0].end("storedButLost");
    expect(names()).toEqual(["submission"]);
    await releaseReads();
    await wait(10_000);
    expect(page().view.status).toBe("SUBMITTED");
    expect(names()).toEqual(["submission"]);
    // As after an answer: it can never be saved, and nothing asks about it when the page is left.
    expect(draftOf("dimensions")).toBeNull();
  });

  it("submitNotTaken_itsAnswerLost_whatWasUnsavedBefore_staysAndIsSaved", async () => {
    await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await acted(() => void page().submit());
    await server.sent[0].end("lost");
    expect(page().view.status).toBe("DRAFT");
    expect(note().value).toBe("Two rooms");
    await wait(10_000);
    expect(names()).toEqual(["submission", "dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it.each(["thePageOfThePress", "aPageOpenedMeanwhile"])("submitRefusedAsBusy_theFieldsOpenWithoutARead: %s", async (which) => {
    const { mountAnew } = await open();
    server.replies = ["hold"];
    await acted(() => void page().submit());
    if (which === "aPageOpenedMeanwhile") await mountAnew();
    const reads = server.reads;
    await server.sent[0].end({ status: 429, body: { code: "RATE_LIMITED" }, retryAfter: 5 });
    expect(server.reads).toBe(reads);
    expect(note().matches(":disabled")).toBe(false);
  });

  it("pressedSave_onItsWay_theNotesStayOpen", async () => {
    await open();
    await typeNote("Two rooms");
    server.replies = ["hold"];
    await press(3);
    expect(page().locks.groups).toEqual(["dimensions"]);
    expect(note().matches(":disabled")).toBe(false);
    await server.sent[0].end();
  });

  it("pageOpenedAnew_underTheAddressOfAnotherLead_itsRead404_theTextGoes_andTheOldPageSendsNothingMore", async () => {
    const { mountAnew } = await open();
    const [noteOfTheLead, noteOfAnother] = [KEY.leadId, "ANOTHER"].map((leadId) => ({ userId: A, leadId, form: "activity" }) as const);
    for (const key of [noteOfTheLead, noteOfAnother]) tabDrafts.set(key, "typed");
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status: 404, body: { code: "X" } };
    await mountAnew("ADDRESS");
    expect(names()).toEqual(["identification"]);
    await server.sent[0].end();
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
    expect([draftOf("identification"), draftOf("dimensions"), kept()]).toEqual([null, null, null]);
    expect([noteOfTheLead, noteOfAnother].map((key) => tabDrafts.get(key))).toEqual([undefined, "typed"]);
  });

  it.each([
    ["409", STALE],
    ["403", { status: 403, body: { code: "ACCESS_DENIED" } }],
  ] as const)("pageLeft_itsSaveRefusedWith%s_afterAnotherSignIn_asksNothing", async (_name, reply) => {
    // The page is loaded again after another sign-in; jsdom only says that it cannot.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { leave } = await open();
    server.replies = ["hold"];
    await typeNote("Two rooms");
    await leave();
    expect(names()).toEqual(["dimensions"]);
    const reads = server.reads;
    await otherUserSignsIn();
    await server.sent[0].end(reply);
    server.releaseRefresh();
    await flush();
    const after = server.reads;
    // The next test starts with the first sign-in again.
    Object.assign(server, { refresh: "ok", user: A });
    document.cookie = "sv_signed_in=gen-1; path=/";
    await acted(() => void window.dispatchEvent(new Event("focus")));
    expect(after).toBe(reads);
  });

  it("pageOpenedAnew_leftBeforeItsReadIsRefused_theOldPageSendsNothingMore", async () => {
    const { mountAnew, leave } = await open();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" }, held: true };
    await mountAnew();
    await leave();
    await releaseReads();
    await server.sent[0].end();
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
    expect(draftOf("dimensions")?.edits).toEqual({ [NOTE_1]: "Two rooms" });
  });

  it("pageOpenedAnew_anOlderReadOfTheOldPageRefused_thePageOnScreenAsksAgainBeforeItSends", async () => {
    const { mountAnew } = await open();
    await typeNote("Two rooms");
    server.replies = [STALE];
    server.readReply = { status: 404, held: true };
    await wait(5_000);
    expect(names()).toEqual(["dimensions"]);
    Object.assign(server, { readReply: "ok", always: "lost" });
    await mountAnew();
    // The new page was answered later than the read that is still out, and its repeat of the save got no answer.
    const [reads, sent] = [server.reads, names().length];
    expect(kept()).not.toBeNull();
    server.readReply = { status: 404 };
    await releaseReads();
    expect(server.reads).toBe(reads + 1);
    await wait(20_000);
    expect(names()).toHaveLength(sent);
    expect([draftOf("dimensions"), kept()]).toEqual([null, null]);
  });

  it("pageStoppedByAnotherOne_shownAgainAndReadable_sendsTheRest", async () => {
    const { mountAbove, backBelow } = await open();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
    await mountAbove();
    await server.sent[0].end();
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
    server.readReply = "ok";
    await backBelow();
    await wait(6_000);
    expect(names()).toEqual(["identification", "dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it("pageStoppedByAnotherOne_shownAgain_sendsNothingBeforeItsReadIsAnswered", async () => {
    const { mountAbove, backBelow } = await open();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
    await mountAbove();
    server.readReply = "hold";
    await backBelow();
    await server.sent[0].end();
    await outOfSight();
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
  });

  it("pageStoppedByAnotherOne_shownAgain_aSecondRefusalOfThatOne_doesNotLetItSend", async () => {
    const { mountAbove, backBelow } = await open();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
    await mountAbove();
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" }, held: true };
    await acted(() => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(server.heldReads).toHaveLength(1);
    server.readReply = "hold";
    await backBelow();
    const reads = server.reads;
    await acted(() => server.heldReads.shift()?.());
    expect(server.reads).toBe(reads + 1);
    await server.sent[0].end();
    await outOfSight();
    await wait(5_000);
    expect(names()).toEqual(["identification"]);
  });

  it("pageOnScreen_aCommandOfAnotherPageRefused_stillSendsWhenItIsLeft", async () => {
    const { mountAnew, leave } = await open();
    const old = page();
    await mountAnew();
    await acted(() => void old.fail({ kind: "forbidden" }, "lead"));
    await typeNote("Two rooms");
    await leave();
    expect(names()).toEqual(["dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it("pageOnScreen_askedToReadAgain_andLeftBeforeTheAnswer_stillSends", async () => {
    const { mountAnew, leave } = await open();
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" }, held: true };
    await readNow();
    server.readReply = "ok";
    await mountAnew();
    await typeNote("Two rooms");
    server.readReply = "hold";
    await acted(() => server.heldReads.shift()?.());
    await leave();
    expect(names()).toEqual(["dimensions"]);
  });

  it("anOlderReadOfAnotherPageRefused403_afterThisOneWasRead_theRestStillGoes", async () => {
    const { mountAnew, leave } = await open();
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" }, held: true };
    await readNow();
    server.readReply = "ok";
    await mountAnew();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    await leave();
    await releaseReads();
    await server.sent[0].end();
    await wait(5_000);
    expect(names()).toEqual(["identification", "dimensions"]);
  });

  it("pageOpenedAnew_refusedOnceAndThenReadable_sendsTheRest", async () => {
    const { mountAnew } = await open();
    await typeGeneral("Back door is open");
    await typeNote("Two rooms");
    server.replies = ["hold"];
    server.readReply = { status: 403, body: { code: "ACCESS_DENIED" } };
    await mountAnew();
    await server.sent[0].end();
    server.readReply = "ok";
    await mountAnew();
    await wait(6_000);
    expect(names()).toEqual(["identification", "dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it("submitFailed_theChecklistGoesOnSaving", async () => {
    await open();
    server.replies = [{ status: 409, body: { code: "CHECKLIST_NOT_READY", errors: [] } }];
    await act(async () => void page().submit());
    await flush();
    await typeNote("Two rooms");
    await wait(5_000);
    expect(names()).toEqual(["submission", "dimensions"]);
  });

  it("forbiddenPhotoCall_keptSaveStays_andGoesAfterTheRead", async () => {
    await open();
    server.replies = ["lost"];
    await typeNote("Two rooms");
    await wait(6_000);
    server.readReply = "hold";
    await act(async () => void page().fail({ kind: "forbidden" }, "lead"));
    // Past the next try, and before the read runs into its own time limit.
    await wait(10_000);
    expect(names()).toHaveLength(1);
    expect(kept()).not.toBeNull();
    server.readReply = "ok";
    await act(async () => server.heldReads.forEach((release) => release()));
    await flush();
    await wait(5_000);
    expect(names()).toEqual(["dimensions", "dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });
});

describe("useAutosave: the session and another device (survey-checklist AS-17, AS-21, AS-23)", { timeout: 60_000 }, () => {
  it("sessionBack_oneRead_thenSendsTheRest", async () => {
    await open();
    Object.assign(server, { refresh: "down", tokenValid: false });
    await typeNote("Two rooms");
    await wait(10_000);
    expect(names()).toEqual([]);
    expect(autosave("dimensions")?.state).toBe("session");
    expect(page().autosave.offline).toEqual(["dimensions"]);
    const reads = server.reads;
    server.refresh = "ok";
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await flush();
    await wait(5_000);
    expect(server.reads).toBe(reads + 1);
    expect(names()).toEqual(["dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it.each(["tokenRefused", "forbidden", "unreadable"] as const)("sessionRefused_%s_doesNotSayThatThePageTries_andSavesAfterThePress", async (refresh) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await open();
    Object.assign(server, { refresh, tokenValid: false });
    await typeNote("Two rooms");
    await wait(10_000);
    expect(autosave("dimensions")?.state).toBe("session");
    const said = "Not saved. We couldn't restore your session. Choose “Try again” above.";
    expect(statusOf(3)).toBe(said);
    await wait(120_000);
    expect(names()).toEqual([]);

    // While the press is answered the sentence stays the same.
    server.refresh = "hold";
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(statusOf(3)).toBe(said);
    server.refresh = "ok";
    await act(async () => server.releaseRefresh());
    await flush();
    await wait(5_000);
    // No press on Save: what was typed goes by itself.
    expect(names()).toEqual(["dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it("sendReady_beforeTheReadThatFollowsTheSession_doesNotBlameTheSession", async () => {
    await open();
    Object.assign(server, { refresh: "down", tokenValid: false });
    await typeNote("Two rooms");
    await wait(10_000);
    Object.assign(server, { refresh: "ok", readReply: "hold" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await flush();
    let ended: Awaited<ReturnType<ChecklistController["autosave"]["sendReady"]>> | null = null;
    await act(async () => void page().autosave.sendReady().then((result) => (ended = result)));
    // The session is back and its button is gone: only the read is still out.
    expect(ended).toEqual({ kind: "no-answer", reason: "network" });
    server.readReply = "ok";
    await releaseReads();
    await wait(5_000);
    expect(storedNote()).toBe("Two rooms");
  });

  it("sessionUnreachable_saysThatThePageTries_andItDoes", async () => {
    await open();
    Object.assign(server, { refresh: "down", tokenValid: false });
    await typeNote("Two rooms");
    await wait(10_000);
    expect(statusOf(3)).toBe("Not saved. We couldn't reach the server to restore your session. We keep trying; you can also choose “Try again” above.");
    server.refresh = "ok";
    await wait(70_000);
    expect(names()).toEqual(["dimensions"]);
    expect(storedNote()).toBe("Two rooms");
  });

  it("conflict_otherDevice_groupStopsUntilTheChoice", async () => {
    await open();
    otherSaves("Three rooms");
    await typeNote("Two rooms");
    await wait(60_000);
    expect(names()).toHaveLength(1);
    expect(conflictOf(3)).toBe(true);
    await typeGeneral("Gate is red");
    await wait(5_000);
    expect(names()).toEqual(["dimensions", "identification"]);
    await press(3, "Discard mine");
    await wait(30_000);
    expect(names()).toHaveLength(2);
    expect(storedNote()).toBe("Three rooms");
  });

  it("saveMineOnTop_isSavedWithoutAPress", async () => {
    await open();
    otherSaves("Three rooms");
    await typeNote("Two rooms");
    await wait(30_000);
    await press(3, "Save mine on top");
    await wait(5_000);
    expect(names()).toHaveLength(2);
    expect(server.sent[1].body.expectedVersion).toBe(2);
    expect(storedNote()).toBe("Two rooms");
  });

  it("olderDraftWithNothingDifferent_isDropped", async () => {
    await edit("dimensions", { [NOTE_1]: "Two rooms" });
    otherSaves("Two rooms");
    // The draft was typed while nobody was signed in to the store yet: it is A's.
    await open();
    expect(draftOf("dimensions")).toBeNull();
    expect(conflictOf(3)).toBe(false);
    await wait(10_000);
    expect(names()).toEqual([]);
  });

  it("draftOnANewerVersionThanTheView_isNotDropped", async () => {
    await act(async () => tabDrafts.set(checklistDraftKey({ ...KEY, group: "dimensions" }), writeChecklistDraft(2, { [NOTE_1]: null }, [])));
    await open();
    expect(draftOf("dimensions")).not.toBeNull();
  });

  it("olderDraft_whileItsSaveIsKept_stays", async () => {
    const { leave, back } = await open();
    server.replies = ["storedButLost", "lost", "hold"];
    await typeNote("Two rooms");
    await wait(6_000);
    await leave();
    await back();
    expect(draftOf("dimensions")?.version).toBe(1);
    await wait(5_000);
    expect(draftOf("dimensions")?.version).toBe(1);
    await server.sent[2].end();
    expect(draftOf("dimensions")).toBeNull();
  });

  it("nothingInBrowserStorage", async () => {
    const written = vi.spyOn(Storage.prototype, "setItem");
    const databases = vi.fn();
    const caches = vi.fn();
    vi.stubGlobal("indexedDB", { open: databases });
    vi.stubGlobal("caches", { open: caches });
    const logged = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    await open();
    server.replies = ["storedButLost", refusal("content.spaces.0.layoutNote")];
    await typeNote("Two rooms");
    await wait(30_000);
    await outOfSight();
    expect(names().length).toBeGreaterThan(1);
    expect(written).not.toHaveBeenCalled();
    expect(databases).not.toHaveBeenCalled();
    expect(caches).not.toHaveBeenCalled();
    expect(logged.flatMap((spy) => spy.mock.calls).map(String).join("\n")).not.toContain("Two rooms");
  });
});
