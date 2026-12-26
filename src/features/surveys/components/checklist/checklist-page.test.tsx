import { act, cleanup, configure, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ApiResult, englishSessionTexts, RequireRole, RequireSession } from "@/features/auth/client";
import { SessionProvider } from "@/features/auth/public";
import { type DraftKey, tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

import { checklistDraftKey, checklistUnansweredKey, readChecklistDraft, readUnanswered, writeChecklistDraft } from "../../lib/checklist/checklist-draft";
import { A, B, C, emptyContent, P1, P2, plain, siteMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import { unitKey } from "../../lib/checklist/units";
import type { ChecklistGroupPath, ChecklistView, MediaItem, MediaList, SurveyBlock } from "../../types";
import { SurveyCallsProvider } from "../survey/survey-calls-context";

// Only the network and the router are fakes: the session, the API client, the queue and the page are the real ones.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
const address = vi.hoisted(() => ({ tab: "edit" }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams({ tab: address.tab }),
}));

// The saves of these tests are the pressed ones; what the page saves by itself is tested in use-autosave.test.tsx.
vi.mock("./use-autosave", async () => {
  const { NO_AUTOSAVE } = await import("./checklist-context");
  return { useAutosave: () => NO_AUTOSAVE };
});

import { ChecklistPage } from "./checklist-page";
import { useChecklist } from "./use-checklist";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const VIEW = viewOf(emptyContent("PARTS"), 1, { media: { available: true, uploadEnabled: true, setVersion: 3 } });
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

/**
 * The API: `session` says how it answers a refresh, `tokenValid` whether it still takes the token it gave last, `gone`
 * that the user no longer sees the lead, `view` the checklist it holds, `afterSave` what a save makes of it, `override` one
 * test's own answers.
 */
const server = { session: "ok" as "ok" | "down" | "over", tokenValid: true, gone: false, downAfterList: false, items: [] as MediaItem[], reads: 0, uploadKeys: [] as string[], sentBytes: [] as string[], view: VIEW, afterSave: null as ChecklistView | null, canHold: false, override: null as ((request: Request) => Promise<Response> | null) | null };

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.endsWith("/auth/session/refresh")) {
    if (server.session === "down") return json(503, {});
    if (server.session === "over") return json(401, {});
    server.tokenValid = true;
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: A, fullName: "Anh Sale", roles: ["SALE"] } });
  }
  // The token runs out as soon as a photo is asked for.
  if (pathname.includes("/content/") && server.session === "down") server.tokenValid = false;
  if (!server.tokenValid) return json(401, {});
  if (server.gone) return json(404, {});
  const own = server.override?.(request) ?? null;
  if (own !== null) return own;
  if (pathname.endsWith("/media") && request.method === "POST") {
    const { uploadKey } = (await request.json()) as { uploadKey: string };
    server.uploadKeys.push(uploadKey);
    return json(201, { media: { id: `M-${uploadKey}`, status: "AWAITING_CONTENT" }, setVersion: 4 });
  }
  if (pathname.endsWith("/media")) {
    if (server.downAfterList) server.session = "down";
    return json(200, { ...LIST, canHold: server.canHold, items: server.items });
  }
  if (pathname.includes("/content/")) return new Response(new Blob(["x"], { type: "image/jpeg" }), { headers: { "Content-Type": "image/jpeg" } });
  if (request.method === "PUT") {
    if (server.afterSave !== null) server.view = server.afterSave;
    return json(200, server.view);
  }
  server.reads += 1;
  return json(200, server.view);
}

/** One finished photo of the checklist; its image is the only thing the page still has to read. */
const PHOTO: MediaItem = {
  id: "M1",
  mediaNo: 1,
  status: "READY",
  statusReason: null,
  spaceId: null,
  spaceCodeAtUpload: null,
  category: "EXTERIOR_ACCESS",
  caption: null,
  captionHidden: false,
  uploadedByUserId: A,
  uploadedByName: "Anh Sale",
  createdAt: "2026-11-01T02:00:00Z",
  removed: null,
  held: null,
  contentAvailable: true,
  unavailableReason: null,
};

/** A photo an ADMIN holds. */
const HELD: MediaItem = { ...PHOTO, held: { at: "2026-11-02T02:00:00Z", byUserId: B, byName: "Binh Leader", reason: "CREDENTIAL_EXPOSURE" } };

/** The checklist after a takeover that kept a snapshot. */
const WITH_TAKEOVER: ChecklistView = {
  ...VIEW,
  takeovers: [{ takeoverNo: 1, kind: "TAKEOVER", fromName: "Binh Leader", toName: "Anh Sale", reason: "Handover", hasSnapshot: true }],
} as ChecklistView;

/** The bytes of a photo: recorded and never answered. */
class SilentXhr {
  status = 0;
  responseText = "";
  withCredentials = false;
  upload = { addEventListener: () => undefined };
  open(_method: string, url: string) {
    server.sentBytes.push(new URL(url).pathname);
  }
  setRequestHeader() {}
  send() {}
  abort() {}
  getResponseHeader() {
    return null;
  }
  addEventListener() {}
}

/** The survey block of the lead: never answered, `data` with status 200, or refused with `status`. */
const block = { status: null as number | null, data: {} as SurveyBlock, asked: 0 };
const refusedBlock = (status: number): ApiResult<never> => ({ ok: false, kind: "http", status, fieldErrors: [] });
const answerOfBlock = async (): Promise<ApiResult<SurveyBlock>> => {
  block.asked += 1;
  if (block.status === 200) return { ok: true, status: 200, data: block.data, replayed: false };
  return block.status === null ? new Promise<never>(() => undefined) : refusedBlock(block.status);
};
const calls = { getLeadSurvey: answerOfBlock, listWards: () => new Promise<never>(() => undefined) };

/**
 * The page as the staff workspace shows it: inside the session gate and the role gate of the layout, and in the
 * `Activity` with which Next hides a route that was left and shows it again on Back (the answer does both).
 */
async function openChecklist(shown: () => Promise<unknown> = () => screen.findByLabelText("Take photo")) {
  const at = (mode: "visible" | "hidden") => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequireSession texts={englishSessionTexts}>
        <RequireRole anyOf={["SALE"]}>
          <SurveyCallsProvider value={calls}>
            <Activity mode={mode}>
              <ChecklistPage leadId={VIEW.leadId ?? ""} checklistId={VIEW.id ?? ""} />
            </Activity>
          </SurveyCallsProvider>
        </RequireRole>
      </RequireSession>
    </NextIntlClientProvider>
  );
  const { rerender } = render(at("visible"));
  await shown();
  return (mode: "visible" | "hidden") => act(async () => rerender(at(mode)));
}

const g3 = () => within(screen.getByRole("region", { name: /^G3/ }));
const note = () => g3().getAllByRole<HTMLTextAreaElement>("textbox", { name: /^Layout/ })[0];
const takePhoto = () => {
  fireEvent.change(screen.getByLabelText(/^Evidence category/), { target: { value: "EXTERIOR_ACCESS" } });
  fireEvent.change(screen.getByLabelText("Take photo"), { target: { files: [new File(["x"], "camera.jpg", { type: "image/jpeg" })] } });
};
const uploads = () => screen.queryByRole("region", { name: "Uploads" });
const outage = "We couldn't reach the server to restore your session. You're still signed in.";

/** The token runs out while the refresh cannot be answered; the next call of the page finds out. */
async function loseSession(refresh: "down" | "over") {
  server.tokenValid = false;
  server.session = refresh;
  takePhoto();
  await screen.findByText(refresh === "down" ? outage : "Session expired");
}

beforeEach(() => {
  block.status = null;
  Object.assign(server, { session: "ok", tokenValid: true, gone: false, downAfterList: false, items: [], reads: 0, uploadKeys: [], sentBytes: [], view: VIEW, afterSave: null, canHold: false, override: null });
  tabDrafts.resetFor(null);
  router.replace.mockClear();
  address.tab = "edit";
  vi.stubGlobal("fetch", vi.fn(answer));
  vi.stubGlobal("XMLHttpRequest", SilentXhr);
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ChecklistPage when the session cannot be refreshed (SV-191)", { timeout: 40_000 }, () => {
  it("keeps the checklist, the typed text and the photo; Try again brings all of it on", async () => {
    await openChecklist();
    const field = note();
    fireEvent.change(field, { target: { value: "Two rooms in a row" } });
    await loseSession("down");

    expect(note()).toBe(field);
    expect(field.value).toBe("Two rooms in a row");
    // The notice shows first, the state of the photo a moment later.
    expect((await within(uploads() as HTMLElement).findAllByText("Waiting")).length).toBeGreaterThan(0);
    expect(server.uploadKeys).toEqual([]);

    server.session = "ok";
    const reads = server.reads;
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await waitFor(() => expect(server.sentBytes).toHaveLength(1));
    expect(screen.queryByText(outage)).toBeNull();
    expect(note()).toBe(field);
    expect(field.value).toBe("Two rooms in a row");
    expect(server.uploadKeys).toHaveLength(1);
    // What the user may still see and do is read again.
    expect(server.reads).toBe(reads + 1);
  });

  it("a photo whose image could not be read meanwhile is read once the session is back", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo");
    server.items = [PHOTO];
    server.downAfterList = true;
    await openChecklist();
    const notice = await screen.findByText(outage);
    expect(notice.closest("[data-notice-strip]")).not.toBeNull();
    // The notice shows first, the image a moment later.
    expect(await screen.findByText("No image")).toBeTruthy();
    Object.assign(server, { session: "ok", downAfterList: false });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect((await screen.findByRole("img", { name: "Photo #1" })).getAttribute("src")).toBe("blob:photo");
  });

  it("a lead given to someone else meanwhile leaves the screen once the session is back", async () => {
    await openChecklist();
    await loseSession("down");
    Object.assign(server, { session: "ok", gone: true });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(screen.queryByLabelText("Take photo")).toBeNull();
    expect(uploads()).toBeNull();
  });

  it("a session the server ended takes the checklist off the screen", async () => {
    await openChecklist();
    await loseSession("over");
    expect(screen.queryByLabelText("Take photo")).toBeNull();
    expect(uploads()).toBeNull();
  });
});

const HAZARD = "01JE2EHAZARD00000000000H01";
const FAN = "01JE2EITEM0000000000000X01";
const hazard = (spaceId: string | null, description = "Loose railing") => ({
  hazardId: HAZARD,
  description,
  severity: "IMPORTANT",
  status: "OPEN",
  statusNote: null,
  ownerReportedOn: null,
  receivedByUserId: null,
  relayBasis: null,
  previous: null,
  spaceId,
});
const fan = (spaceId: string | null) => ({ itemId: FAN, label: "Fan", presence: "YES", quantity: 1, condition: null, note: null, spaceId });

/** Edits typed on version 1 of a group and still in the tab. */
function typed(group: ChecklistGroupPath, edits: Record<string, unknown>, created: string[] = [], touched?: Record<string, string[]>) {
  const key = checklistDraftKey({ userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "", group });
  tabDrafts.set(key, writeChecklistDraft(1, edits as never, created, touched as never));
}

/** The checklist with the hazard saved in `spaceId`; G5 and G6 were saved again since the edits (version 2). */
function withHazard(spaceId: string | null): ChecklistView {
  const content = emptyContent("PARTS");
  content.safety.hazards = { state: "VALUE", value: [{ ...hazard(spaceId), meta: siteMeta() }], naReason: null } as never;
  const { groups } = viewOf(content);
  const newer = <T,>(entry: T) => ({ ...entry, version: 2 });
  return { ...VIEW, groups: { ...groups, safety: newer(groups?.safety), amenities: newer(groups?.amenities) } };
}

/** The checklist after a G1 save that removed P2. */
function withoutP2(): ChecklistView {
  const after = viewOf(emptyContent("PARTS"), 2);
  for (const entry of Object.values(after.groups ?? {})) {
    const content = entry?.content as { spaces?: { spaceId?: string }[] };
    if (content.spaces) content.spaces = content.spaces.filter((space) => space.spaceId === P1);
  }
  return { ...after, media: VIEW.media };
}

const group = (no: number) => within(screen.getByRole("region", { name: new RegExp(`^G${no} `) }));
const compared = (no: number) => group(no).getAllByRole("listitem").filter((item) => item.textContent?.includes("Yours")).map((item) => [...item.querySelectorAll("p")].map((line) => line.textContent));

/** An owner fix report that B heard, and `view` after `enteredBy` saved it with another word on how it reached them. */
const reported = (relayBasis: string) => ({ ...hazard(P1), status: "OWNER_REPORTED_FIXED", statusNote: "Fixed", ownerReportedOn: "2026-10-20", receivedByUserId: B, relayBasis });
function savedMeanwhile(view: ChecklistView, enteredBy = B): ChecklistView {
  const content = emptyContent("PARTS");
  content.safety.hazards = { state: "VALUE", value: [{ ...reported("Told in the office"), meta: siteMeta({ enteredByUserId: enteredBy }) }], naReason: null } as never;
  const { groups } = viewOf(content);
  return { ...view, groups: { ...groups, safety: { ...groups?.safety, version: 2 } } } as ChecklistView;
}
const TEXT_NOT_KEPT = "Not kept: P1 · Risks · How it reached you: Her message";

describe("ChecklistPage names the space of an edit (SV-073)", { timeout: 40_000 }, () => {
  it("compareView_hazardAndOtherItem_nameTheirSpace", async () => {
    server.view = withHazard(P1);
    typed("safety", { [unitKey.hazard(HAZARD)]: hazard(P1, "Railing repaired badly") });
    typed("amenities", { [unitKey.otherItem(FAN)]: fan(P2) }, [unitKey.otherItem(FAN)]);
    await openChecklist();

    expect(compared(5)).toEqual([["P1 · Risks", "Saved now: Loose railing", "Yours: Railing repaired badly"]]);
    expect(compared(6)).toEqual([["P2 · Other items", "Saved now: Nothing", "Yours: Fan: Yes"]]);
  });

  it("compareView_removedHazard_namesTheSpaceItIsSavedIn", async () => {
    server.view = withHazard(P2);
    typed("safety", { [unitKey.hazard(HAZARD)]: null });
    await openChecklist();
    expect(compared(5)).toEqual([["P2 · Risks", "Saved now: Loose railing · Severity: Important", "Yours: Removed"]]);
  });

  it("compareView_hazardMovedToAnotherSpace_namesBoth", async () => {
    server.view = withHazard(P1);
    typed("safety", { [unitKey.hazard(HAZARD)]: hazard(null) });
    await openChecklist();
    expect(compared(5)).toEqual([["Risks", "Saved now: P1 · Loose railing", "Yours: Whole property · Loose railing"]]);
  });

  it("saveMine_statementSavedMeanwhile_namesTheTextItDoesNotKeep", async () => {
    server.view = savedMeanwhile(VIEW);
    typed("safety", { [unitKey.hazard(HAZARD)]: reported("Her message") });
    await openChecklist();

    // Both sides say the same but for this text, so it is shown before the choice and after it: it can be copied.
    expect(compared(5)).toEqual([
      ["P1 · Risks", "Saved now: Loose railing · How it reached you: Told in the office", "Yours: Loose railing · How it reached you: Her message"],
    ]);
    fireEvent.click(group(5).getByRole("button", { name: "Save mine on top" }));
    expect(group(5).getByText(TEXT_NOT_KEPT)).toBeTruthy();
    expect(group(5).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
  });

  it("openConflict_anotherFieldOfTheRiskChanges_theTextIsStillShownAndNamed", async () => {
    server.view = savedMeanwhile(VIEW);
    typed("safety", { [unitKey.hazard(HAZARD)]: reported("Her message") });
    await openChecklist();
    fireEvent.change(group(5).getByLabelText(/^Description/), { target: { value: "Loose railing upstairs" } });
    expect(compared(5)[0][2]).toBe("Yours: Loose railing upstairs · How it reached you: Her message");
    fireEvent.click(group(5).getByRole("button", { name: "Save mine on top" }));
    expect(group(5).getByText(TEXT_NOT_KEPT)).toBeTruthy();
    expect(group(5).getByLabelText<HTMLTextAreaElement>(/^Description/).value).toBe("Loose railing upstairs");
  });

  /** The body of the last save of G5. */
  const sentRisks = async (request: Request) => ((await request.json()) as { content: { hazards: { value: unknown[] } } }).content.hazards.value;

  it("saveMine_onlyTheDescriptionEdited_theNewerReportIsShownAndSent", async () => {
    // jsdom lays nothing out: it has no scrollIntoView.
    Element.prototype.scrollIntoView = () => undefined;
    const sent: Promise<unknown[]>[] = [];
    server.view = savedMeanwhile(VIEW);
    server.override = (request) => {
      if (request.method === "PUT") sent.push(sentRisks(request.clone()));
      return null;
    };
    // Typed while the risk was still open.
    typed("safety", { [unitKey.hazard(HAZARD)]: hazard(P1, "Loose railing upstairs") }, [], { [unitKey.hazard(HAZARD)]: ["description"] });
    await openChecklist();
    expect(compared(5)).toEqual([["P1 · Risks", "Saved now: Loose railing", "Yours: Loose railing upstairs"]]);
    expect(group(5).getByLabelText<HTMLSelectElement>(/^Status(?! note)/).value).toBe("OWNER_REPORTED_FIXED");

    fireEvent.click(group(5).getByRole("button", { name: "Save mine on top" }));
    expect(group(5).queryByText(/^Not kept:/)).toBeNull();
    await act(async () => void fireEvent.click(group(5).getByRole("button", { name: "Save" })));
    // Another person's risk is changed: it is corrected with a reason.
    const box = within(group(5).getByRole("group", { name: "Correction" }));
    const fill = (label: RegExp, value: string) => fireEvent.change(box.getByLabelText(label), { target: { value } });
    fill(/^Reason for the correction/, "Seen again");
    fill(/^Date of the basis/, "2026-10-23");
    fill(/^Basis/, "On site");
    await act(async () => void fireEvent.click(box.getByRole("button", { name: "Save with the correction" })));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(await sent[0]).toEqual([{ ...reported("Told in the office"), description: "Loose railing upstairs" }]);
  });

  it("compareView_twoReports_namesBothWithTheStaffWhoHeardThem", async () => {
    server.view = savedMeanwhile(VIEW);
    typed("safety", { [unitKey.hazard(HAZARD)]: { ...reported("Her message"), ownerReportedOn: "2026-10-22", receivedByUserId: C } }, [], { [unitKey.hazard(HAZARD)]: ["report"] });
    await openChecklist();
    expect(compared(5)).toEqual([
      [
        "P1 · Risks",
        "Saved now: Loose railing · Owner said on 20/10/2026 (heard by Binh Leader; passed on: Told in the office)",
        "Yours: Loose railing · Owner said on 22/10/2026 (heard by Chi Manager; passed on: Her message)",
      ],
    ]);
  });

  it("compareView_aNewRiskOverNoneSeen_namesBoth", async () => {
    const newer = withHazard(null);
    const { safety } = newer.groups ?? {};
    const none = { ...safety, content: { ...safety?.content, hazards: { state: "VALUE", naReason: null, value: [] } } };
    server.view = { ...newer, groups: { ...newer.groups, safety: none } } as ChecklistView;
    typed("safety", { [unitKey.hazard(HAZARD)]: hazard(P1) }, [unitKey.hazard(HAZARD)]);
    await openChecklist();
    expect(compared(5)).toEqual([
      ["P1 · Risks", "Saved now: Nothing", "Yours: Loose railing"],
      ["Risks", "Saved now: None seen", "Yours: Risks seen"],
    ]);
  });

  it("saveMine_ownStatement_theTypedTextStaysAnEdit_andNeedsACorrection", async () => {
    // jsdom lays nothing out: it has no scrollIntoView.
    Element.prototype.scrollIntoView = () => undefined;
    // Saved by A meanwhile, in another tab: the box is theirs to go on with.
    server.view = savedMeanwhile(VIEW, A);
    typed("safety", { [unitKey.hazard(HAZARD)]: reported("Her message") });
    await openChecklist();
    expect(compared(5)).toEqual([
      ["P1 · Risks", "Saved now: Loose railing · How it reached you: Told in the office", "Yours: Loose railing · How it reached you: Her message"],
    ]);
    fireEvent.click(group(5).getByRole("button", { name: "Save mine on top" }));
    expect(group(5).queryByText(/^Not kept:/)).toBeNull();
    expect(group(5).getByRole<HTMLTextAreaElement>("textbox", { name: /^How it reached you/ }).value).toBe("Her message");
    await act(async () => void fireEvent.click(group(5).getByRole("button", { name: "Save" })));
    expect(group(5).getByRole("group", { name: "Correction" })).toBeTruthy();
  });

  it("notKept_aTypedText_staysThroughASaveAndThePreview_untilDismissed", async () => {
    server.view = savedMeanwhile(VIEW);
    typed("safety", { [unitKey.hazard(HAZARD)]: reported("Her message"), "safety/egress": plain("VALUE", "Two exits") });
    const show = await openChecklist();
    fireEvent.click(group(5).getByRole("button", { name: "Save mine on top" }));
    await act(async () => void fireEvent.click(group(5).getByRole("button", { name: "Save" })));
    await waitFor(() => expect(group(5).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true));
    expect(group(5).getByText(TEXT_NOT_KEPT)).toBeTruthy();

    address.tab = "preview";
    await show("visible");
    expect(screen.queryByText(TEXT_NOT_KEPT)).toBeNull();
    address.tab = "edit";
    await show("visible");
    const dismiss = group(5).getByRole("button", { name: "Dismiss" });
    dismiss.focus();
    fireEvent.click(dismiss);
    expect(screen.queryByText(/^Not kept:/)).toBeNull();
    expect(document.activeElement).toBe(group(5).getByRole("heading", { name: /^G5 / }));
  });

  it("ownG1Save_aTextTypedOnOverTheOwnStatement_staysAnUnsavedChange", async () => {
    // Left by a save of G5 that went out while they were still typing: the same statement, on the version on screen.
    const withReport = (view: ChecklistView): ChecklistView =>
      ({ ...view, groups: { ...view.groups, safety: { ...VIEW.groups?.safety, content: savedMeanwhile(VIEW, A).groups?.safety?.content } } }) as ChecklistView;
    server.view = withReport(VIEW);
    const typedOn = { [unitKey.hazard(HAZARD)]: reported("Told in the office by phone") };
    typed("safety", typedOn);
    await openChecklist();

    // The risk is in P1: the G1 save leaves G5 on its version.
    server.afterSave = withReport(withoutP2());
    fireEvent.click(group(1).getByRole("button", { name: "Remove P2" }));
    await act(async () => void fireEvent.click(group(1).getByRole("button", { name: "Save" })));

    // The G1 save has ended: the group can be saved.
    await waitFor(() => expect(group(5).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(false));
    expect(group(5).queryByText(/^Not kept:/)).toBeNull();
    const draft = tabDrafts.get(checklistDraftKey({ userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "", group: "safety" }));
    expect(readChecklistDraft(draft ?? "")).toEqual({ version: 1, edits: typedOn, created: [], touched: { [unitKey.hazard(HAZARD)]: ["report"] } });
  });

  it("notKept_aTypedText_goesWhenTheChecklistIsLeft", async () => {
    server.view = savedMeanwhile(VIEW);
    typed("safety", { [unitKey.hazard(HAZARD)]: reported("Her message") });
    const show = await openChecklist();
    fireEvent.click(group(5).getByRole("button", { name: "Save mine on top" }));
    expect(group(5).getByText(TEXT_NOT_KEPT)).toBeTruthy();
    await show("hidden");
    await show("visible");
    await screen.findByRole("region", { name: /^G5 / });
    expect(screen.queryByText(/^Not kept:/)).toBeNull();
  });

  it("notKept_afterTheirSpaceWasRemoved_namesIt", async () => {
    typed("dimensions", { [unitKey.spaceField("dimensions", P2, "area")]: sourced("VALUE", 9, "MEASURED") });
    typed("safety", { [unitKey.hazardList]: { state: "VALUE", none: false }, [unitKey.hazard(HAZARD)]: hazard(P2) }, [unitKey.hazard(HAZARD)]);
    typed("amenities", { [unitKey.otherItem(FAN)]: fan(P2) }, [unitKey.otherItem(FAN)]);
    await openChecklist();

    server.afterSave = withoutP2();
    fireEvent.click(group(1).getByRole("button", { name: "Remove P2" }));
    await act(async () => void fireEvent.click(group(1).getByRole("button", { name: "Save" })));

    expect(await group(3).findByText("Not kept: P2 · Area (m2)")).toBeTruthy();
    expect(group(5).getByText("Not kept: P2 · Risks")).toBeTruthy();
    expect(group(6).getByText("Not kept: P2 · Other items")).toBeTruthy();
  });

  it("notKept_pageLeftAndShownAgain_stillNamesTheRemovedSpace", async () => {
    typed("dimensions", { [unitKey.spaceField("dimensions", P2, "area")]: sourced("VALUE", 9, "MEASURED") });
    const show = await openChecklist();
    server.afterSave = withoutP2();
    fireEvent.click(group(1).getByRole("button", { name: "Remove P2" }));
    await act(async () => void fireEvent.click(group(1).getByRole("button", { name: "Save" })));
    await group(3).findByText("Not kept: P2 · Area (m2)");

    await show("hidden");
    await show("visible");
    await screen.findByRole("region", { name: /^G3 / });
    expect(group(3).getByText(/^Not kept:/).textContent).toBe("Not kept: P2 · Area (m2)");
  });

  it("compareView_spaceRemovedByAnotherSave_isStillNamed_andSoIsWhatSaveMineDrops", async () => {
    await openChecklist();
    fireEvent.change(g3().getAllByRole<HTMLTextAreaElement>("textbox", { name: /^Layout/ })[1], { target: { value: "Attic room" } });
    // Any other save of this page brings the newer checklist, without P2.
    server.afterSave = withoutP2();
    fireEvent.change(group(1).getAllByRole("textbox").at(-1) as HTMLElement, { target: { value: "Seen by daylight" } });
    await act(async () => void fireEvent.click(group(1).getByRole("button", { name: "Save" })));

    await waitFor(() => expect(compared(3)[0][0]).toBe("P2 · Layout note"));
    fireEvent.click(group(3).getByRole("button", { name: "Save mine on top" }));
    expect(group(3).getByText("Not kept: P2 · Layout note")).toBeTruthy();
    fireEvent.click(group(3).getByRole("button", { name: "Dismiss" }));
    expect(group(3).queryByText(/^Not kept:/)).toBeNull();
  });
});

describe("ChecklistPage of a lead that is gone (SV-158)", { timeout: 20_000 }, () => {
  it("requalifyDraft_leadGoneOnTheChecklistPage_isDropped", async () => {
    const draft = { userId: A, leadId: VIEW.leadId ?? "", form: "surveyRequalify" } as const;
    await openChecklist();
    tabDrafts.set(draft, "typed on the lead page");
    server.gone = true;
    fireEvent.change(note(), { target: { value: "x" } });
    await act(async () => void fireEvent.click(g3().getByRole("button", { name: "Save" })));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(tabDrafts.get(draft) ?? "").toBe("");
  });

  it.each([
    ["refusesTheReadToo_isDropped", 403, undefined],
    ["stillShowsTheChecklist_isKept", 200, "typed on the lead page"],
  ] as const)("requalifyDraft_saveForbidden_andThePage_%s_andTheTypedEditStays", async (_name, read, left) => {
    const draft = { userId: A, leadId: VIEW.leadId ?? "", form: "surveyRequalify" } as const;
    await openChecklist();
    tabDrafts.set(draft, "typed on the lead page");
    fireEvent.change(note(), { target: { value: "Two rooms in a row" } });
    let reads = 0;
    server.override = (request) => {
      if (request.method === "PUT") return Promise.resolve(json(403, { code: "ACCESS_DENIED" }));
      if (!request.url.endsWith(`/${VIEW.id}`)) return null;
      reads += 1;
      return Promise.resolve(read === 403 ? json(403, { code: "ACCESS_DENIED" }) : json(200, VIEW));
    };
    await act(async () => void fireEvent.click(g3().getByRole("button", { name: "Save" })));
    await waitFor(() => expect(reads).toBe(1));
    // The read is answered a moment later: a check that waits for "still there" would pass before that.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(tabDrafts.get(draft)).toBe(left);
    const edits = checklistDraftKey({ userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "", group: "dimensions" });
    expect(tabDrafts.get(edits)).toContain("Two rooms in a row");
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("ChecklistPage, a 403 of what it reads (SV-158)", { timeout: 20_000 }, () => {
  const OF_THIS_LEAD = { userId: A, leadId: VIEW.leadId ?? "", form: "surveyRequalify" } as const;
  const OF_ANOTHER = { ...OF_THIS_LEAD, leadId: "01JE2EHEAD0000000000000015" };
  const reasons = () => [tabDrafts.get(OF_THIS_LEAD), tabDrafts.get(OF_ANOTHER)];
  const refuseReads = () => {
    server.override = (request) => (request.url.endsWith(`/${VIEW.id}`) ? Promise.resolve(json(403, { code: "ACCESS_DENIED" })) : null);
  };
  beforeEach(() => {
    for (const draft of [OF_THIS_LEAD, OF_ANOTHER]) tabDrafts.set(draft, "typed on a lead page");
  });

  it("requalifyDrafts_firstReadForbidden_goForEveryLeadOfTheUser", async () => {
    refuseReads();
    await openChecklist(() => screen.findByText(en.Session.forbiddenNotice));
    expect(reasons()).toEqual([undefined, undefined]);
  });

  it("surveyBlockForbidden_theChecklistIsReadAgain_andItsAnswerDecides", async () => {
    block.status = 403;
    await openChecklist();
    await waitFor(() => expect(server.reads).toBe(2));
    // The checklist can still be read: nothing is dropped, and it is asked once.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(server.reads).toBe(2);
    expect(reasons()).toEqual(["typed on a lead page", "typed on a lead page"]);
  });

  it("surveyBlockForbidden_andTheReadAfterItToo_dropsTheReasons", async () => {
    block.status = 403;
    let reads = 0;
    server.override = (request) => {
      if (!request.url.endsWith(`/${VIEW.id}`)) return null;
      reads += 1;
      return Promise.resolve(reads === 1 ? json(200, VIEW) : json(403, { code: "ACCESS_DENIED" }));
    };
    await openChecklist(() => waitFor(() => expect(reads).toBe(2)));
    await waitFor(() => expect(reasons()).toEqual([undefined, undefined]));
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

const OTHER_LEAD = "01JE2EHEAD0000000000000015";
const NOT_OF_THE_LEAD = ["bulkAssignNote", `${OTHER_LEAD} activity`].sort();
const refuseNow = (status: number) => json(status, { code: "X" });
const refuse = (status: number) => Promise.resolve(json(status, { code: "X", correlationId: "c-refused" }));

describe("ChecklistPage, what a refusal leaves of the typed text (SV-158)", { timeout: 40_000 }, () => {
  const EDITS = `checklist:${VIEW.id}:dimensions`;
  const UNANSWERED = `checklist:${VIEW.id}:unanswered`;
  /** What the tab keeps now: the forms of this lead, those of anything else with their lead. */
  const kept = () => {
    const names: string[] = [];
    tabDrafts.clearMatching(({ leadId, form }) => {
      names.push(leadId === "" || leadId === VIEW.leadId ? form : `${leadId} ${form}`);
      return false;
    });
    return names.sort();
  };
  const all = [...LEAD_FORMS, EDITS, ...NOT_OF_THE_LEAD].sort();
  const editsAndReasonGone = all.filter((name) => name !== EDITS && name !== "surveyRequalify");
  const nothing = async (): Promise<void> => undefined;
  const pathOf = (request: Request) => new URL(request.url).pathname;
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const saveG3 = () => act(async () => void fireEvent.click(g3().getByRole("button", { name: "Save" })));
  const inDialog = (name: string) => act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name })));

  beforeEach(() => {
    for (const form of LEAD_FORMS) tabDrafts.set({ userId: A, leadId: VIEW.leadId ?? "", form }, "typed on the lead page");
    tabDrafts.set({ userId: A, leadId: OTHER_LEAD, form: "activity" }, "typed for another lead");
    tabDrafts.set({ userId: A, leadId: "", form: "bulkAssignNote" }, "typed on the list");
    typed("dimensions", { [unitKey.spaceField("dimensions", P1, "layoutNote")]: "Two rooms in a row" });
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };
  });

  // Whoever no longer holds the lead can send none of it, wherever it was typed.
  it.each([
    ["theFirstRead", "GET", `/${VIEW.id}`, nothing],
    ["aLaterRead", "GET", "/never", () => saveG3()],
    ["thePhotoList", "GET", "/media", nothing],
    ["aSave", "PUT", "/dimensions", () => saveG3()],
  ] as const)("typedText_404Of_%s_goesForThisLead_andOnlyForThisLead", async (name, method, path, save) => {
    const typedFirst = name === "aLaterRead" || name === "aSave";
    if (typedFirst) await openChecklist();
    let saved = false;
    server.override = (request) => {
      // A save that met a newer version asks for the read.
      if (name === "aLaterRead" && request.method === "PUT") {
        saved = true;
        return refuse(409);
      }
      if (saved && pathOf(request).endsWith(`/${VIEW.id}`)) return refuse(404);
      return request.method === method && pathOf(request).endsWith(path) ? refuse(404) : null;
    };
    if (typedFirst) await save();
    else await openChecklist(() => waitFor(() => expect(router.replace).toHaveBeenCalled()));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    await settle();
    expect(kept()).toEqual(NOT_OF_THE_LEAD);
  });

  // The page was left before its read was answered: what the answer says of the typed text holds all the same.
  it.each([
    ["404", 404, NOT_OF_THE_LEAD],
    ["403", 403, all.filter((name) => name !== "surveyRequalify")],
    ["500", 500, all],
  ] as const)("typedText_%s_ofAReadAnsweredWhileThePageIsHidden", async (_name, status, left) => {
    let end: (response: Response) => void = () => undefined;
    let asked = 0;
    server.override = (request) => {
      if (!pathOf(request).endsWith(`/${VIEW.id}`)) return null;
      asked += 1;
      return new Promise<Response>((resolve) => (end = resolve));
    };
    const show = await openChecklist(() => waitFor(() => expect(asked).toBe(1)));
    await show("hidden");
    await act(async () => end(json(status, { code: "X" })));
    await settle();
    expect(kept()).toEqual([...left].sort());
    // Whoever left is on another page by now.
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("typedText_404_ofAnOlderReadThanOneThatSucceeded_dropsNothing_alsoWhileHidden", async () => {
    const ends: ((response: Response) => void)[] = [];
    let holds = false;
    server.override = (request) => {
      if (request.method === "PUT") return refuse(409);
      if (!holds || !pathOf(request).endsWith(`/${VIEW.id}`)) return null;
      return new Promise<Response>((resolve) => ends.push(resolve));
    };
    const show = await openChecklist();
    holds = true;
    await saveG3();
    await waitFor(() => expect(ends).toHaveLength(1));
    await show("hidden");
    await show("visible");
    await waitFor(() => expect(ends).toHaveLength(2));
    await act(async () => ends[1](json(200, VIEW)));
    await show("hidden");
    await act(async () => ends[0](refuseNow(404)));
    await settle();
    expect(kept()).toContain("activity");
  });

  it("typedText_404_ofThePageThatWasClosed_afterTheNextOneWasRead_dropsNothing", async () => {
    let end: ((response: Response) => void) | null = null;
    server.override = (request) => (pathOf(request).endsWith(`/${VIEW.id}`) ? new Promise<Response>((resolve) => (end ??= resolve)) : null);
    await openChecklist(() => waitFor(() => expect(end).not.toBeNull()));
    cleanup();
    server.override = null;
    await openChecklist();
    await act(async () => end?.(refuseNow(404)));
    await settle();
    expect(kept()).toEqual(all);
  });

  // A photo or a snapshot that is gone may be all that the 404 says.
  it.each([
    ["upload", [], false, async (): Promise<void> => takePhoto()],
    ["content/thumbnail", [PHOTO], false, nothing],
    [
      "removal",
      [PHOTO],
      false,
      async () => {
        fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
        await inDialog("Remove");
      },
    ],
    [
      "hold",
      [PHOTO],
      true,
      async () => {
        fireEvent.click(await screen.findByRole("button", { name: "Hold" }));
        fireEvent.change(screen.getByLabelText("Reason for the hold"), { target: { value: "SECURITY_INCIDENT" } });
        await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Hold the photo" })));
      },
    ],
    ["hold-release", [HELD], true, async (): Promise<void> => void fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }))],
  ] as const)("typedText_404OfOnePhoto_%s_leaves_andDropsTheChecklistEditsAndTheReasonOnly", async (path, items, canHold, press) => {
    Object.assign(server, { items: [...items], canHold });
    server.override = (request) => {
      const refused = path === "upload" ? pathOf(request).endsWith("/media") && request.method === "POST" : pathOf(request).endsWith(`/${path}`);
      return refused ? refuse(404) : null;
    };
    await openChecklist();
    await press();
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    await settle();
    expect(kept()).toEqual(editsAndReasonGone);
  });

  it("typedText_404OfASnapshot_leaves_andDropsTheChecklistEditsAndTheReasonOnly", async () => {
    server.view = WITH_TAKEOVER;
    server.override = (request) => (pathOf(request).endsWith("/takeovers/1") ? refuse(404) : null);
    await openChecklist();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "View snapshot" })));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    await settle();
    expect(kept()).toEqual(editsAndReasonGone);
  });

  it("typedText_404OfASnapshot_dropsTheTextNamedAsNotKept", async () => {
    server.view = savedMeanwhile(WITH_TAKEOVER);
    typed("safety", { [unitKey.hazard(HAZARD)]: reported("Her message") });
    const show = await openChecklist();
    fireEvent.click(screen.getByRole("button", { name: "Save mine on top" }));
    expect(screen.getByText(TEXT_NOT_KEPT)).toBeTruthy();
    server.override = (request) => (pathOf(request).endsWith("/takeovers/1") ? refuse(404) : null);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "View snapshot" })));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());

    server.override = null;
    await show("hidden");
    await show("visible");
    fireEvent.click(await screen.findByRole("button", { name: en.OwnerLeads.checklist.takeover.closeSnapshot }));
    await screen.findByRole("region", { name: /^G5 / });
    expect(screen.queryByText(/^Not kept:/)).toBeNull();
  });

  it("typedText_404OfTakingAPhotoOut_staysAndReadsAgain_andNothingGoes", async () => {
    server.items = [{ ...PHOTO, carriedFromChecklistNo: 1 }];
    server.override = (request) => (pathOf(request).endsWith("/deselection") ? refuse(404) : null);
    await openChecklist();
    const reads = server.reads;
    fireEvent.click(await screen.findByRole("button", { name: "Remove from this revision" }));
    await inDialog("Remove from this revision");
    await waitFor(() => expect(server.reads).toBe(reads + 1));
    await settle();
    expect(router.replace).not.toHaveBeenCalled();
    expect(note().value).toBe("Two rooms in a row");
    expect(kept()).toEqual(all);
  });

  it("typedText_404OfTheSurveyBlock_dropsNothing_andTheChecklistStays", async () => {
    block.status = 404;
    await openChecklist();
    await settle();
    expect(router.replace).not.toHaveBeenCalled();
    expect(note().value).toBe("Two rooms in a row");
    expect(kept()).toEqual(all);
  });

  it.each([
    ["403", () => refuse(403), []],
    ["409", () => refuse(409), []],
    // The save has no answer: it is kept beside what was typed (survey-checklist AS-D7b).
    ["429", () => refuse(429), [UNANSWERED]],
    ["503", () => refuse(503), [UNANSWERED]],
    ["noConnection", () => Promise.reject(new TypeError("Failed to fetch")), [UNANSWERED]],
  ] as const)("typedText_%sOfASave_dropsNothing", async (_name, answered, keptToo) => {
    server.override = (request) => (request.method === "PUT" ? answered() : null);
    await openChecklist();
    await saveG3();
    await settle();
    expect(router.replace).not.toHaveBeenCalled();
    expect(note().value).toBe("Two rooms in a row");
    expect(kept()).toEqual([...all, ...keptToo].sort());
  });

  it.each([
    ["andTheReadAllowsEditing_saysWhy_andStaysEditable", 200, true],
    ["andTheReadDoesNotAnswer_saysWhy_andIsReadOnly", 503, false],
  ] as const)("contentShown_403OfASave_%s", async (_name, read, editable) => {
    await openChecklist();
    server.override = (request) => {
      if (request.method === "PUT") return refuse(403);
      return read !== 200 && pathOf(request).endsWith(`/${VIEW.id}`) ? refuse(read) : null;
    };
    await saveG3();
    await settle();
    expect(screen.getAllByText(en.OwnerLeads.checklist.errors.forbidden).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("SV-E2EA-AA2N");
    expect(screen.queryAllByRole("button", { name: "Save" }).length > 0).toBe(editable);
  });

  it("contentShown_403OfASnapshot_saysItDidNotLoad_andBackIsTheChecklist", async () => {
    server.view = WITH_TAKEOVER;
    server.override = (request) => (pathOf(request).endsWith("/takeovers/1") ? refuse(403) : null);
    await openChecklist();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "View snapshot" })));
    expect(await screen.findByText(en.OwnerLeads.checklist.takeover.snapshotFailed)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.takeover.closeSnapshot }));
    expect(note().value).toBe("Two rooms in a row");
    expect(kept()).toEqual(all);
  });
});

describe("ChecklistPage when its own read is refused (SV-158)", { timeout: 40_000 }, () => {
  const assigneeOnly = en.OwnerLeads.checklist.errors.forbidden;
  const pathOf = (request: Request) => new URL(request.url).pathname;
  const isRead = (request: Request) => request.method === "GET" && pathOf(request).endsWith(`/${VIEW.id}`);
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const click = (scope: { getByRole: typeof screen.getByRole }, name: string) => act(async () => void fireEvent.click(scope.getByRole("button", { name })));
  const retry = () => click(screen, en.OwnerLeads.errors.retry);
  const refused = () => screen.findByText(en.Session.forbiddenNotice);
  const lead = `/workspace/owner-leads/${VIEW.leadId}`;

  /** Nothing of the checklist on the page: the notice, its code, the retry and the way back only. */
  function expectNoticeOnly() {
    expect(document.body.textContent).toBe(
      [en.OwnerLeads.checklist.page.backToLead, en.Session.forbiddenNotice, "Support code: c-refused", en.OwnerLeads.errors.retry].join(""),
    );
    expect(screen.getByRole("link").getAttribute("href")).toBe(lead);
  }

  /** Types in G3 and saves; the save is refused, and so is every read until `server.override` changes. */
  async function saveRefusedWithTheRead() {
    fireEvent.change(note(), { target: { value: "Two rooms in a row" } });
    server.override = (request) => (request.method === "PUT" || isRead(request) ? refuse(403) : null);
    await click(g3(), "Save");
    await refused();
  }

  it("firstRead_showsTheNoticeOnly_andTryAgainOpensTheChecklist", async () => {
    server.override = (request) => (isRead(request) ? refuse(403) : null);
    await openChecklist(refused);
    expectNoticeOnly();
    server.override = null;
    await retry();
    expect(await screen.findByLabelText("Take photo")).toBeTruthy();
    expect(screen.queryByText(en.Session.forbiddenNotice)).toBeNull();
  });

  it("firstReadNotAnswered_saysSo_withItsCode_andTryAgainOpensTheChecklist", async () => {
    server.override = (request) => (isRead(request) ? refuse(503) : null);
    await openChecklist(() => screen.findByText(en.OwnerLeads.checklist.page.loadFailed));
    expect(document.body.textContent).toBe(
      [en.OwnerLeads.checklist.page.backToLead, en.OwnerLeads.checklist.page.loadFailed, "Support code: c-refused", en.OwnerLeads.errors.retry].join(""),
    );
    server.override = null;
    await retry();
    expect(await screen.findByLabelText("Take photo")).toBeTruthy();
    expect(screen.queryByText(en.OwnerLeads.checklist.page.loadFailed)).toBeNull();
  });

  /** The notice, or the message of a read that failed, with the element that takes the focus around it. */
  const focusTarget = () => screen.getByText(en.Session.forbiddenNotice).closest('[tabindex="-1"]');

  it("laterRead_theFocusGoesToTheNotice_whenWhatHeldItIsGone", async () => {
    await openChecklist();
    note().focus();
    await saveRefusedWithTheRead();
    await waitFor(() => expect(document.activeElement).toBe(focusTarget()));
    expect(focusTarget()).not.toBeNull();
  });

  it.each([
    [403, en.Session.forbiddenNotice],
    [503, en.OwnerLeads.checklist.page.loadFailed],
  ])("tryAgain_whileItReads_saysSo_andASecond%sIsReadOutAgain", async (status, message) => {
    const waiting: (() => void)[] = [];
    server.override = (request) => (isRead(request) ? refuse(status) : null);
    await openChecklist(() => screen.findByText(message));
    server.override = (request) => (isRead(request) ? new Promise((resolve) => waiting.push(() => resolve(json(status, { code: "X" })))) : null);
    const alert = screen.getByRole("alert");
    const button = screen.getByRole("button", { name: en.OwnerLeads.errors.retry });
    button.focus();
    await retry();
    expect([button.textContent, button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([
      en.OwnerLeads.checklist.page.loading,
      "true",
      "true",
    ]);
    // Another press sends nothing, and the button keeps the focus.
    await act(async () => void fireEvent.click(button));
    expect(waiting).toHaveLength(1);
    expect(document.activeElement).toBe(button);

    await act(async () => waiting[0]());
    await waitFor(() => expect(button.textContent).toBe(en.OwnerLeads.errors.retry));
    expect([button.getAttribute("aria-busy"), button.getAttribute("aria-disabled")]).toEqual([null, null]);
    expect(screen.getByRole("alert").textContent).toContain(message);
    expect(screen.getByRole("alert")).not.toBe(alert);
    runPendingEffects();
    expect(document.activeElement).toBe(button);
  });

  it.each([403, 503])("tryAgain_thatWorksAfterA%s_handsTheFocusToTheTitle", async (status) => {
    server.override = (request) => (isRead(request) ? refuse(status) : null);
    await openChecklist(() => screen.findByRole("button", { name: en.OwnerLeads.errors.retry }));
    screen.getByRole("button", { name: en.OwnerLeads.errors.retry }).focus();
    server.override = null;
    await retry();
    const title = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it("laterRead_takesTheChecklistOffThePage_andTryAgainBringsTheEditsBack_withoutTheSentenceOfTheSave", async () => {
    await openChecklist();
    await saveRefusedWithTheRead();
    await settle();
    expectNoticeOnly();
    server.override = null;
    await retry();
    expect(await screen.findByLabelText("Take photo")).toBeTruthy();
    expect(note().value).toBe("Two rooms in a row");
    expect(screen.queryByText(assigneeOnly)).toBeNull();
    expect(g3().getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("photoList_andTheReadAfterItToo_showsTheNoticeOnly_andItsSentenceDoesNotComeBack", async () => {
    server.override = (request) => (pathOf(request).endsWith("/media") || (isRead(request) && server.reads > 0) ? refuse(403) : null);
    await openChecklist(refused);
    await settle();
    expectNoticeOnly();
    server.override = null;
    await retry();
    await screen.findByLabelText("Take photo");
    expect(screen.queryByText(assigneeOnly)).toBeNull();
  });

  it("theBannerOfAnEarlierSurvey_goesToo_andIsReadAgain", async () => {
    server.view = { ...VIEW, checklistNo: 2, visit: { ...VIEW.visit, appointmentNo: 2, intentCycle: 1 } };
    Object.assign(block, { status: 200, data: { appointments: [{ status: "VISITED", appointmentNo: 1, intentCycle: 1, checklists: [{ checklistNo: 1 }] }] } });
    let readStatus: number | null = null;
    server.override = (request) => (readStatus !== null && (request.method === "PUT" || isRead(request)) ? refuse(readStatus) : null);
    const banner = () => screen.queryByText(/survey #1/i);
    await openChecklist();
    await waitFor(() => expect(banner()).not.toBeNull());
    for (const [status, shown] of [[503, false], [200, true]] as const) {
      fireEvent.change(note(), { target: { value: `Typed before ${status}` } });
      readStatus = 403;
      await click(g3(), "Save");
      await refused();
      readStatus = null;
      Object.assign(block, { status, asked: 0 });
      await retry();
      await screen.findByLabelText("Take photo");
      await waitFor(() => expect(block.asked).toBe(1));
      await settle();
      expect(banner() !== null).toBe(shown);
    }
  });

  it("aPhoto_isReadAgainOnceTheChecklistIsBack", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo");
    server.items = [PHOTO];
    await openChecklist();
    await screen.findByRole("img", { name: "Photo #1" });
    await saveRefusedWithTheRead();
    server.override = null;
    await retry();
    expect((await screen.findByRole("img", { name: "Photo #1" })).getAttribute("src")).toBe("blob:photo");
  });

  it("aSnapshotOnScreen_goesToo_andTheEditsShowOnReturn", async () => {
    server.view = WITH_TAKEOVER;
    typed("dimensions", { [unitKey.spaceField("dimensions", P1, "layoutNote")]: "Two rooms in a row" });
    let answerMedia = 0;
    server.override = (request) => {
      if (pathOf(request).endsWith("/takeovers/1")) return Promise.resolve(json(200, { snapshot: { groups: VIEW.groups } }));
      // The photo list the page asks for when it is looked at again is refused, and the read after it.
      if (pathOf(request).endsWith("/media")) return answerMedia++ > 0 ? refuse(403) : null;
      return isRead(request) && answerMedia > 1 ? refuse(403) : null;
    };
    await openChecklist();
    await click(screen, "View snapshot");
    await screen.findByRole("heading", { name: "Snapshot before takeover #1" });
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await refused();
    expectNoticeOnly();
    server.override = null;
    await retry();
    await screen.findByLabelText("Take photo");
    expect(note().value).toBe("Two rooms in a row");
  });

  it("aSaveOnItsWay_answeredAfterTheNotice_showsNothingByItself", async () => {
    await openChecklist();
    fireEvent.change(group(1).getAllByRole("textbox").at(-1) as HTMLElement, { target: { value: "Seen by daylight" } });
    let answerSave = (): void => undefined;
    let reads = 0;
    server.override = (request) => {
      if (pathOf(request).endsWith("/identification")) return new Promise((resolve) => (answerSave = () => resolve(json(200, viewOf(emptyContent("PARTS"), 2)))));
      if (isRead(request)) reads += 1;
      return pathOf(request).endsWith("/media") || isRead(request) ? refuse(403) : null;
    };
    await click(group(1), "Save");
    // The photo list the page asks for when it is looked at again is refused, and the read after it.
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await refused();
    await act(async () => answerSave());
    await settle();
    // The answer asks for a read, and that one decides.
    expect(reads).toBe(2);
    expectNoticeOnly();
  });

  it("aSaveRefusedAfterTheNotice_andAReadThatIsNotAnswered_leaveNoSentenceForTheReturn", async () => {
    await openChecklist();
    fireEvent.change(group(1).getAllByRole("textbox").at(-1) as HTMLElement, { target: { value: "Seen by daylight" } });
    let answerSave = (): void => undefined;
    let readStatus = 403;
    server.override = (request) => {
      if (pathOf(request).endsWith("/identification")) return new Promise((resolve) => (answerSave = () => resolve(json(403, { code: "X" }))));
      if (isRead(request)) return refuse(readStatus);
      return pathOf(request).endsWith("/media") ? refuse(403) : null;
    };
    await click(group(1), "Save");
    // The photo list the page asks for when it is looked at again is refused, and the read after it.
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await refused();
    readStatus = 503;
    await act(async () => answerSave());
    await screen.findByText(en.OwnerLeads.checklist.page.loadFailed);
    server.override = null;
    await retry();
    await screen.findByLabelText("Take photo");
    expect(screen.queryByText(assigneeOnly)).toBeNull();
  });

  describe("two reads on their way", () => {
    let answers: ((response: Response) => void)[] = [];
    let showAgain: Awaited<ReturnType<typeof openChecklist>>;
    const answerRead = (index: number, status: number) => act(async () => answers[index](json(status, status === 200 ? VIEW : { code: "X" })));

    /** The survey block and the photo list are refused as the page opens, and each asks for a read. */
    async function openWithTwoReads() {
      answers = [];
      block.status = 403;
      let first = true;
      server.override = (request) => {
        if (pathOf(request).endsWith("/media")) return refuse(403);
        if (!isRead(request)) return null;
        if (first) {
          first = false;
          return null;
        }
        return new Promise((resolve) => answers.push(resolve));
      };
      showAgain = await openChecklist(() => waitFor(() => expect(answers.length).toBe(2)));
      expect(document.body.textContent).toContain("SV-E2EA-AA2N");
    }

    it("theOlderRefused_theNewerNotAnswered_noChecklistStays", async () => {
      await openWithTwoReads();
      await answerRead(0, 403);
      expect(screen.getByText(en.Session.forbiddenNotice)).toBeTruthy();
      await answerRead(1, 503);
      expect(screen.getByText(en.OwnerLeads.checklist.page.loadFailed)).toBeTruthy();
      expect(document.body.textContent).not.toContain("SV-E2EA-AA2N");
    });

    it("theOlderGone_leavesOnce_andWhatWasTypedGoes", async () => {
      tabDrafts.set({ userId: A, leadId: VIEW.leadId ?? "", form: "activity" }, "typed");
      await openWithTwoReads();
      await answerRead(0, 404);
      expect(router.replace).toHaveBeenCalledTimes(1);
      await answerRead(1, 404);
      expect(router.replace).toHaveBeenCalledTimes(1);
      expect(tabDrafts.get({ userId: A, leadId: VIEW.leadId ?? "", form: "activity" })).toBeUndefined();
    });

    it.each([403, 404])("theOlderAnswers%sAfterTheNewerSucceeded_changesNothing", async (status) => {
      await openWithTwoReads();
      await answerRead(1, 200);
      await answerRead(0, status);
      await settle();
      expect(document.body.textContent).toContain("SV-E2EA-AA2N");
      expect(router.replace).not.toHaveBeenCalled();
    });

    it("theOlderNotAnswered_theNewerDecides", async () => {
      await openWithTwoReads();
      await answerRead(0, 503);
      expect(document.body.textContent).toContain("SV-E2EA-AA2N");
      await answerRead(1, 403);
      expect(screen.getByText(en.Session.forbiddenNotice)).toBeTruthy();
      expect(document.body.textContent).not.toContain("SV-E2EA-AA2N");
    });

    // While the page is hidden the refusal takes what was typed (SV-158); once it is shown again its newer read decides.
    it.each([
      ["whileHidden_takesWhatWasTyped_andMovesNobody", false, undefined],
      ["onceShownAgain_changesNothing", true, "typed"],
    ])("aReadOfAPageThatWasLeft_refused_%s", async (_name, back, left) => {
      await openWithTwoReads();
      const reason = { userId: A, leadId: VIEW.leadId ?? "", form: "surveyRequalify" } as const;
      tabDrafts.set(reason, "typed");
      await showAgain("hidden");
      if (back) {
        await showAgain("visible");
        await waitFor(() => expect(answers.length).toBe(3));
      }
      await answerRead(0, 404);
      await answerRead(1, 403);
      expect(screen.queryByText(en.Session.forbiddenNotice)).toBeNull();
      expect(tabDrafts.get(reason)).toBe(left);
      expect(router.replace).not.toHaveBeenCalled();
    });
  });

  it("closingTheTab_stillAsksForTheKeptEdits_andOnlyForThem", async () => {
    const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    server.override = (request) => (isRead(request) ? refuse(403) : null);
    await openChecklist(refused);
    expect(asks()).toBe(false);
    server.override = null;
    await retry();
    await screen.findByLabelText("Take photo");
    await saveRefusedWithTheRead();
    expect(asks()).toBe(true);
    // Another try that is not answered keeps the edits, and the question.
    server.override = (request) => (isRead(request) ? refuse(503) : null);
    await retry();
    await screen.findByText(en.OwnerLeads.checklist.page.loadFailed);
    expect(asks()).toBe(true);
  });
});

describe("ChecklistPage, the reason of a correction (SV-403)", { timeout: 40_000 }, () => {
  /** B measured P1 of G3, so a change of it by A needs a correction. */
  function measuredByB(): ChecklistView {
    const content = emptyContent("PARTS");
    Object.assign(content.dimensions.spaces?.[0] ?? {}, {
      area: { ...sourced("VALUE", 40, "MEASURED"), meta: siteMeta({ enteredByUserId: B, enteredByName: "Binh Leader", observedByUserId: B, lastSource: "MEASURED" }) },
    });
    return { ...viewOf(content), media: VIEW.media };
  }
  const box = () => within(g3().getByRole("group", { name: "Correction" }));
  const field = (label: RegExp) => box().getByLabelText<HTMLInputElement>(label);
  const typedCorrection = () => [/^Reason for the correction/, /^Date of the basis/, /^Basis/].map((label) => field(label).value);
  const press = (name: string) => act(async () => void fireEvent.click(g3().getByRole("button", { name })));
  const TYPED = ["Measured again with the owner", "2026-10-23", "Laser meter on site"];

  beforeEach(() => {
    // jsdom lays nothing out: it has no scrollIntoView.
    Element.prototype.scrollIntoView = () => undefined;
  });

  /** Changes what B measured, writes the correction and saves it; the server does not take it. */
  async function saveRefused() {
    server.view = measuredByB();
    const show = await openChecklist();
    fireEvent.change(g3().getByRole("textbox", { name: "Area (m2)" }), { target: { value: "35" } });
    await press("Save");
    fireEvent.change(field(/^Reason for the correction/), { target: { value: TYPED[0] } });
    fireEvent.change(field(/^Date of the basis/), { target: { value: TYPED[1] } });
    fireEvent.change(field(/^Basis/), { target: { value: TYPED[2] } });
    server.override = (request) => (request.method === "PUT" ? Promise.resolve(json(422, { code: "OTHER" })) : null);
    await press("Save with the correction");
    await waitFor(() => expect(g3().getByRole("status").textContent).toBe(en.OwnerLeads.checklist.panel.notSavedRefused));
    return show;
  }

  it("correction_saveNotAccepted_isStillThereForTheNextSave", async () => {
    await saveRefused();
    await press("Save");
    expect(typedCorrection()).toEqual(TYPED);

    let sent: unknown = null;
    server.override = (request) => {
      if (request.method === "PUT") void request.clone().json().then((body: { correction: unknown }) => (sent = body.correction));
      return null;
    };
    await press("Save with the correction");
    await waitFor(() => expect(sent).toEqual({ reason: TYPED[0], basis: { confirmedOn: TYPED[1], text: TYPED[2] } }));
  });

  it("correction_pageLeftAfterTheFailedSave_isThereOnReturn_asTheEditsAre", async () => {
    const show = await saveRefused();
    await show("hidden");
    await show("visible");
    await screen.findByRole("region", { name: /^G3 / });
    await press("Save");
    expect(typedCorrection()).toEqual(TYPED);
  });

  it("correction_theChecklistItselfRefusedAfterASave_isThereOnceItIsReadAgain (SV-158)", async () => {
    await saveRefused();
    server.override = (request) =>
      request.method === "PUT" || new URL(request.url).pathname.endsWith(`/${VIEW.id}`) ? refuse(403) : null;
    await press("Save");
    await press("Save with the correction");
    await screen.findByText(en.Session.forbiddenNotice);
    server.override = null;
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.errors.retry })));
    await screen.findByRole("region", { name: /^G3 / });
    await press("Save");
    expect(typedCorrection()).toEqual(TYPED);
  });
});

describe("ChecklistPage, a photo that is no longer the user's to see (SV-074)", { timeout: 40_000 }, () => {
  /** The reads of full files that are on their way, with the signal that stops each. */
  let full: AbortSignal[] = [];
  const never = () => new Promise<Response>(() => undefined);

  beforeEach(() => {
    full = [];
    // The API client copies its request on the way to `fetch`. In Node a copy's signal hears of an abort only while both
    // the copy and the request it was made from are in memory, and nothing holds them once the client waits: a garbage
    // collection, likelier in a long run, left the signal here silent for good.
    const requests: Request[] = [];
    vi.stubGlobal(
      "Request",
      class extends Request {
        constructor(...args: ConstructorParameters<typeof Request>) {
          super(...args);
          requests.push(this);
        }
      },
    );
    let made = 0;
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:photo-${++made}`);
    vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };
  });

  async function downloadPhoto() {
    server.items = [PHOTO];
    server.override = (request) => {
      if (!request.url.includes("/content/full")) return null;
      full.push(request.signal);
      return never();
    };
    await openChecklist();
    fireEvent.click(await screen.findByRole("button", { name: "Open photo #1" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Download" })));
    await waitFor(() => expect(full).toHaveLength(1));
    expect(full[0].aborted).toBe(false);
  }

  it("download_viewerLeftForTheRemovalOfItsPhoto_stops", async () => {
    await downloadPhoto();
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" })));
    expect(full[0].aborted).toBe(true);
  });

  it("download_photoRemovedBySomeoneElse_stopsWithTheNextList", async () => {
    await downloadPhoto();
    server.items = [];
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(full[0].aborted).toBe(true);
  });

  it.each([
    ["removal", null, "Remove"],
    ["deselection", 1, "Remove from this revision"],
  ] as const)("heldDetails_403OfA_%s_goBeforeAnythingIsReadAgain", async (path, carriedFromChecklistNo, button) => {
    const held: MediaItem = {
      ...PHOTO,
      id: "M2",
      mediaNo: 2,
      caption: "Key under the mat",
      held: { at: "2026-11-02T02:00:00Z", byUserId: B, byName: "Binh Leader", reason: "CREDENTIAL_EXPOSURE" },
    };
    Object.assign(server, { items: [{ ...PHOTO, carriedFromChecklistNo }, held], canHold: true });
    await openChecklist();
    await screen.findByText("Key under the mat");
    let refused = 0;
    server.override = (request) => {
      if (!request.url.endsWith(`/${path}`)) return refused > 0 ? never() : null;
      refused += 1;
      return Promise.resolve(json(403, { code: "ACCESS_DENIED" }));
    };
    fireEvent.click(screen.getAllByRole("button", { name: button })[0]);
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: button })));
    await waitFor(() => expect(refused).toBe(1));
    await waitFor(() => expect(screen.queryByText("Key under the mat")).toBeNull());
    expect(screen.queryByText(/Binh Leader since/)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    // The images go too, those of the photos that are not held as well.
    const images = vi.mocked(URL.createObjectURL).mock.results.map((result) => result.value as string);
    expect(images.length).toBeGreaterThan(0);
    expect(vi.mocked(URL.revokeObjectURL).mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining(images));
  });
});

describe("ChecklistPage sends one command at a time (survey-checklist AS-D3)", { timeout: 40_000 }, () => {
  const T1 = "2026-10-23T05:00:00Z";
  const T2 = "2026-10-23T05:10:00Z";
  const T3 = "2026-10-23T05:20:00Z";
  const NOTE = unitKey.spaceField("dimensions", P1, "layoutNote");
  const ROUTE = "parts/accessRoute";
  const ALL = { identification: 2, parts: 2, dimensions: 2, condition: 2, safety: 2, amenities: 2, terms: 2 };
  const KEY = { userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "" };
  const COMPARE = "This group changed since you opened it. Compare and choose.";

  type HeldPut = { group: string; body: { expectedVersion: number; content: Record<string, unknown> } & Record<string, unknown>; answer(status: number, body?: unknown): Promise<void>; lose(): Promise<void> };
  /** Every PUT and takeover of the page, in the order they left; each waits for its test. */
  const sent: HeldPut[] = [];
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const groups = () => sent.map((each) => each.group);
  const statusOf = (no: number) => group(no).getByRole("status").textContent;
  const press = (no: number, name = "Save") => act(async () => void fireEvent.click(group(no).getByRole("button", { name })));
  const generalNote = () => group(1).getAllByRole<HTMLTextAreaElement>("textbox").at(-1) as HTMLTextAreaElement;
  const draftOf = (of: ChecklistGroupPath) => readChecklistDraft(tabDrafts.get(checklistDraftKey({ ...KEY, group: of })) ?? "");
  const unanswered = () => readUnanswered(tabDrafts.get(checklistUnansweredKey(KEY)) ?? "");
  const inConflict = (no: number) => group(no).queryByText(COMPARE) !== null;

  /** `view` with these groups moved to a version at one time, as one save moves them. */
  function moved(view: ChecklistView, versions: Partial<Record<ChecklistGroupPath, number>>, updatedAt: string): ChecklistView {
    const entries = Object.entries(versions).map(([name, version]) => [name, { ...view.groups?.[name as ChecklistGroupPath], version, updatedAt, updatedByName: "Anh Sale" }]);
    return { ...view, version: (view.version ?? 0) + 1, groups: { ...view.groups, ...Object.fromEntries(entries) } };
  }

  function hold() {
    server.override = (request) => {
      const { pathname } = new URL(request.url);
      if (request.method !== "PUT" && !pathname.endsWith("/takeovers")) return null;
      return request.json().then(
        (body) =>
          new Promise<Response>((resolve, reject) => {
            const end = async (run: () => void) => {
              await act(async () => run());
              await settle();
            };
            sent.push({
              group: pathname.split("/").at(-1) ?? "",
              body,
              answer: (status, answered) => end(() => resolve(json(status, answered))),
              lose: () => end(() => reject(new TypeError("Failed to fetch"))),
            });
          }),
      );
    };
  }

  /** The page reads the checklist again: a refused photo list asks for it. */
  async function readAgain(status = 403) {
    const own = server.override;
    let asked = false;
    server.override = (request) => {
      if (asked || !new URL(request.url).pathname.endsWith("/media")) return own?.(request) ?? null;
      asked = true;
      return refuse(status);
    };
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await settle();
    expect(asked).toBe(true);
  }

  /** A save of G2 is out; whatever is pressed next waits behind it. */
  async function openWithG2Out() {
    typed("parts", { [ROUTE]: plain("VALUE", "Lane") });
    const show = await openChecklist();
    await press(2);
    await waitFor(() => expect(groups()).toEqual(["parts"]));
    return show;
  }

  /** The user removed P2 in G1 and saved it: the save is out. */
  async function openWithACascadeOut() {
    const show = await openChecklist();
    fireEvent.click(group(1).getByRole("button", { name: "Remove P2" }));
    await press(1);
    await waitFor(() => expect(groups()).toEqual(["identification"]));
    return show;
  }

  beforeEach(() => {
    sent.length = 0;
    hold();
    Element.prototype.scrollIntoView = () => undefined;
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };
  });

  it("save_whileAnotherGroupIsOut_waits_andUsesTheNewContent", async () => {
    typed("dimensions", { [NOTE]: "Two rooms" });
    await openWithG2Out();
    fireEvent.click(group(1).getByRole("button", { name: "Remove P2" }));
    await press(1);
    await press(3);
    await settle();
    expect(groups()).toEqual(["parts"]);
    expect(statusOf(3)).toBe("Saving…");

    await sent[0].answer(200, moved(VIEW, { parts: 2 }, T1));
    expect(groups()).toEqual(["parts", "identification"]);
    expect(sent[1].body.otherGroupVersions).toMatchObject({ parts: 2, dimensions: 1 });

    await sent[1].answer(200, moved(withoutP2(), { ...ALL, parts: 3 }, T2));
    expect(groups()).toEqual(["parts", "identification", "dimensions"]);
    expect(sent[2].body.expectedVersion).toBe(2);
    expect(sent[2].body.content.spaces).toMatchObject([{ spaceId: P1, layoutNote: "Two rooms" }]);
    expect(sent[2].body.content.spaces).toHaveLength(1);
  });

  it("save_nothingLeftAtItsTurn_endsAsSavedWithoutACall", async () => {
    typed("dimensions", { [NOTE]: "Two rooms" });
    await openWithG2Out();
    await press(3);
    // Someone wrote the same meanwhile.
    const same = emptyContent("PARTS");
    Object.assign(same.dimensions.spaces?.[0] ?? {}, { layoutNote: "Two rooms" });
    await sent[0].answer(200, moved({ ...viewOf(same), media: VIEW.media }, { parts: 2, dimensions: 2 }, T1));
    expect(groups()).toEqual(["parts"]);
    expect(statusOf(3)).toMatch(/^Saved /);
    expect(draftOf("dimensions")).toBeNull();
  });

  it("save_valueBecameRecordedMeanwhile_asksForTheCorrection", async () => {
    typed("dimensions", { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 35, "MEASURED") });
    await openWithG2Out();
    await press(3);
    const recorded = emptyContent("PARTS");
    Object.assign(recorded.dimensions.spaces?.[0] ?? {}, {
      area: { ...sourced("VALUE", 40, "MEASURED"), meta: siteMeta({ enteredByUserId: B, observedByUserId: B, lastSource: "MEASURED" }) },
    });
    await sent[0].answer(200, moved({ ...viewOf(recorded), media: VIEW.media }, { parts: 2 }, T1));
    expect(g3().getByRole("group", { name: "Correction" })).toBeTruthy();
    expect(groups()).toEqual(["parts"]);
  });

  it("save_problemAtItsTurn_marksTheField_andTheNextCommandRuns", async () => {
    typed("dimensions", { [NOTE]: "x".repeat(1001) });
    await openWithG2Out();
    fireEvent.change(generalNote(), { target: { value: "Gate is red" } });
    await press(3);
    await press(1);
    await sent[0].answer(200, moved(VIEW, { parts: 2 }, T1));
    expect(note().getAttribute("aria-invalid")).toBe("true");
    expect(groups()).toEqual(["parts", "identification"]);
  });

  it("save_noAnswer_keepsTheText_andIsNotPressedAgainByItself", async () => {
    await openChecklist();
    fireEvent.change(note(), { target: { value: "Two rooms" } });
    await press(3);
    expect(unanswered()).toMatchObject({ group: "dimensions", pressed: true, cascade: false, versions: { dimensions: 1 } });
    await sent[0].lose();
    expect(note().value).toBe("Two rooms");
    expect(statusOf(3)).toBe(en.OwnerLeads.checklist.panel.notSavedNetwork);
    expect(unanswered()?.sent.edits).toEqual({ [NOTE]: "Two rooms" });
    await settle();
    expect(sent).toHaveLength(1);
  });

  it.each([
    [413, {}],
    [422, { code: "OTHER" }],
  ])("save_413OrUnknown422_saysNotAccepted: %s", async (status, body) => {
    await openChecklist();
    fireEvent.change(note(), { target: { value: "Two rooms" } });
    await press(3);
    await sent[0].answer(status, body);
    expect(statusOf(3)).toBe("Not saved: the server did not accept this group. Choose Save to try again.");
    expect(note().value).toBe("Two rooms");
    expect(unanswered()).toBeNull();
  });

  const signOut = () => act(async () => tabDrafts.resetFor(null));
  it.each([
    ["signedOut", signOut, "answered"],
    ["signedOut", signOut, "lost"],
    ["leadGone", () => readAgain(404), "answered"],
    ["leadGone", () => readAgain(404), "lost"],
  ] as const)("answer_afterSignOutOr404_writesNoEditBack: %s", async (_name, end, how) => {
    await openChecklist();
    fireEvent.change(note(), { target: { value: "Two rooms" } });
    await press(3);
    await end();
    expect(unanswered()).toBeNull();
    await (how === "answered" ? sent[0].answer(200, moved(VIEW, { dimensions: 2 }, T1)) : sent[0].lose());
    const left: string[] = [];
    tabDrafts.clearMatching(({ form }) => {
      left.push(form);
      return false;
    });
    expect(left).toEqual([]);
  });

  it("answer_storeAndScreen_changeTogether", async () => {
    let release = (): void => undefined;
    server.override = (request) => (request.method === "PUT" ? new Promise((resolve) => (release = () => resolve(json(200, after)))) : null);
    const stored = emptyContent("PARTS");
    Object.assign(stored.dimensions.spaces?.[0] ?? {}, { layoutNote: "Two rooms" });
    const after = moved({ ...viewOf(stored), media: VIEW.media }, { dimensions: 2 }, T1);
    // The value is not in the box's own memory: only the draft and the view hold it.
    typed("dimensions", { [NOTE]: "Two rooms" });
    await openChecklist();
    await press(3);
    const seen: string[] = [];
    const stop = tabDrafts.subscribe(() => queueMicrotask(() => seen.push(note().value)));
    // Outside `act`, which would draw everything at once.
    release();
    await waitFor(() => expect(draftOf("dimensions")).toBeNull());
    stop();
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(["Two rooms"]));
  });

  it.each(["save", "takeover"] as const)("anotherUserSignsIn_aWaitingSaveOrTakeover_isNotSent: %s", async (waiting) => {
    // The page is loaded again after another sign-in; jsdom only says that it cannot.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    typed("dimensions", { [NOTE]: "Two rooms" });
    typed("parts", { [ROUTE]: plain("VALUE", "Lane") });
    render(<SessionProvider>{null}</SessionProvider>);
    await openChecklist();
    await press(2);
    if (waiting === "save") await press(3);
    else {
      server.view = { ...moved(VIEW, {}, T1), holderUserId: B, holderName: "Binh Leader", editable: false, readOnlyReason: "TAKEOVER_REQUIRED" } as ChecklistView;
      await readAgain();
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.takeover.button })));
      const dialog = within(screen.getByRole("dialog"));
      fireEvent.change(dialog.getByLabelText(/^Reason/), { target: { value: "Handover" } });
      fireEvent.change(dialog.getByLabelText(/^Date/), { target: { value: "2026-10-23" } });
      fireEvent.change(dialog.getByLabelText(/^Basis/), { target: { value: "Told by phone" } });
      await act(async () => void fireEvent.click(dialog.getByRole("button", { name: en.OwnerLeads.checklist.takeover.save })));
    }
    expect(sent).toHaveLength(1);

    // Another tab signs in as B; this one restores that sign-in, which takes a moment.
    let restored = (): void => undefined;
    const other = { accessToken: "of-b", expiresIn: 900, tokenType: "Bearer", user: { userId: B, fullName: "Binh Leader", roles: ["SALE"] } };
    vi.stubGlobal(
      "fetch",
      vi.fn((request: Request) => (request.url.endsWith("/auth/session/refresh") ? new Promise<Response>((resolve) => (restored = () => resolve(json(200, other)))) : answer(request))),
    );
    document.cookie = "sv_signed_in=gen-2; path=/";
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(draftOf("dimensions")).not.toBeNull();
    await sent[0].answer(200, moved(VIEW, { parts: 2 }, T1));
    await act(async () => restored());
    await settle();
    expect(sent).toHaveLength(1);

    // The next test starts with the first sign-in again.
    document.cookie = "sv_signed_in=gen-1; path=/";
    await act(async () => void window.dispatchEvent(new Event("focus")));
  });

  it("cascade_answerLost_sentAgain_otherGroupsAreRebased", async () => {
    typed("dimensions", { [NOTE]: "Two rooms" });
    await openWithACascadeOut();
    await sent[0].lose();
    expect(draftOf("dimensions")?.version).toBe(1);
    await press(1);
    expect(sent[1].body).toEqual(sent[0].body);
    await sent[1].answer(200, moved(withoutP2(), ALL, T2));
    expect(draftOf("dimensions")).toMatchObject({ version: 2, edits: { [NOTE]: "Two rooms" } });
    expect(inConflict(3)).toBe(false);
    expect(sent).toHaveLength(2);
  });

  it("cascade_readBeforeTheAnswer_otherGroupsAreRebased", async () => {
    typed("dimensions", { [NOTE]: "Two rooms" });
    await openWithACascadeOut();
    server.view = moved(withoutP2(), ALL, T2);
    await readAgain();
    expect(inConflict(3)).toBe(false);
    await sent[0].answer(200, server.view);
    expect(draftOf("dimensions")?.version).toBe(2);
    expect(inConflict(3)).toBe(false);
  });

  it("cascade_pageLeftAndOpened_sentAgain_otherGroupsAreRebased", async () => {
    typed("dimensions", { [NOTE]: "Two rooms" });
    const show = await openWithACascadeOut();
    await sent[0].lose();
    server.view = moved(withoutP2(), ALL, T2);
    await show("hidden");
    await show("visible");
    await screen.findByRole("region", { name: /^G3 / });
    await press(1);
    expect(sent[1].body).toEqual(sent[0].body);
    await sent[1].answer(200, server.view);
    expect(draftOf("dimensions")?.version).toBe(2);
    expect(draftOf("identification")).toBeNull();
    expect(inConflict(3)).toBe(false);
  });

  it.each(["withARead", "onlyInTheAnswer"])("cascade_anotherPersonSavedTheGroupMeanwhile_staysAConflict: %s", async (how) => {
    typed("dimensions", { [NOTE]: "Two rooms" });
    await openWithACascadeOut();
    // The removal changed nothing in G3 that the server compares: only its own time tells whose version 2 it is.
    if (how === "withARead") {
      server.view = moved(VIEW, { dimensions: 2 }, T1);
      await readAgain();
    }
    server.view = moved(moved(withoutP2(), ALL, T2), { dimensions: 2 }, T1);
    await sent[0].answer(200, server.view);
    expect(draftOf("dimensions")?.version).toBe(1);
    expect(inConflict(3)).toBe(true);
  });

  it("cascade_aReadNewerThanTheAnswer_noFalseConflict", async () => {
    await openWithACascadeOut();
    const answered = moved(withoutP2(), ALL, T2);
    server.view = moved(answered, { dimensions: 3 }, T3);
    await readAgain();
    const key = checklistDraftKey({ ...KEY, group: "dimensions" });
    await act(async () => tabDrafts.set(key, writeChecklistDraft(3, { [NOTE]: "Two rooms" }, [])));
    await sent[0].answer(200, answered);
    expect(draftOf("dimensions")?.version).toBe(3);
    expect(inConflict(3)).toBe(false);
  });

  it("turn_thatThrows_freesThePanel", async () => {
    const inside = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <SurveyCallsProvider value={calls}>{children}</SurveyCallsProvider>
        </RequireSession>
      </NextIntlClientProvider>
    );
    const { result } = renderHook(() => useChecklist(VIEW.leadId ?? "", VIEW.id ?? ""), { wrapper: inside });
    await waitFor(() => expect(result.current?.load.state).toBe("ready"));
    const free = result.current.locks;
    await act(async () => {
      const broken = result.current.turn("dimensions", () => Promise.reject(new Error("broken")), () => undefined);
      await expect(broken).rejects.toThrow("broken");
    });
    expect(result.current.locks).toEqual(free);
    await act(async () => expect(await result.current.turn("dimensions", async ({ view }) => view.id, () => undefined)).toBe(VIEW.id));
  });

  it("leadGone_dropsWhatIsNamedAsNotKept", async () => {
    const inside = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <SurveyCallsProvider value={calls}>{children}</SurveyCallsProvider>
        </RequireSession>
      </NextIntlClientProvider>
    );
    const { result } = renderHook(() => useChecklist(VIEW.leadId ?? "", VIEW.id ?? ""), { wrapper: inside });
    await waitFor(() => expect(result.current?.load.state).toBe("ready"));
    // A name without a text stays when the page is only hidden, so nothing but the leaving takes it away.
    act(() => result.current.addNotKept("safety", [{ key: unitKey.hazard(HAZARD), spaceId: null }]));
    expect(result.current.notKept.safety).toHaveLength(1);
    server.gone = true;
    await act(async () => void result.current.reload());
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(result.current.notKept).toEqual({});
  });

  it("submit_dropsTheTextNamedAsNotKept", async () => {
    const inside = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <SurveyCallsProvider value={calls}>{children}</SurveyCallsProvider>
        </RequireSession>
      </NextIntlClientProvider>
    );
    server.override = (request) => (request.url.endsWith("/submission") ? Promise.resolve(json(200, { checklist: VIEW })) : null);
    const { result } = renderHook(() => useChecklist(VIEW.leadId ?? "", VIEW.id ?? ""), { wrapper: inside });
    await waitFor(() => expect(result.current?.load.state).toBe("ready"));
    act(() => result.current.addNotKept("safety", [{ key: unitKey.hazard(HAZARD), spaceId: null, relay: "Her message" }]));
    expect(result.current.notKept.safety).toHaveLength(1);
    await act(async () => expect(await result.current.submit()).toEqual({ kind: "saved" }));
    expect(result.current.notKept).toEqual({});
  });
});
