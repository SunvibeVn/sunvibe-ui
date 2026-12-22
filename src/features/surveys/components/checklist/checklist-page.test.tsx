import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireRole, RequireSession } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { checklistDraftKey, writeChecklistDraft } from "../../lib/checklist/checklist-draft";
import { A, emptyContent, P1, P2, siteMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import { unitKey } from "../../lib/checklist/units";
import type { ChecklistGroupPath, ChecklistView, MediaItem, MediaList } from "../../types";
import { SurveyCallsProvider } from "../survey/survey-calls-context";

// Only the network and the router are fakes: the session, the API client, the queue and the page are the real ones.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("tab=edit"),
}));

import { ChecklistPage } from "./checklist-page";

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
 * that the user no longer sees the lead, `view` the checklist it holds, `afterSave` what a save makes of it.
 */
const server = { session: "ok" as "ok" | "down" | "over", tokenValid: true, gone: false, downAfterList: false, items: [] as MediaItem[], reads: 0, uploadKeys: [] as string[], sentBytes: [] as string[], view: VIEW, afterSave: null as ChecklistView | null };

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
  if (pathname.endsWith("/media") && request.method === "POST") {
    const { uploadKey } = (await request.json()) as { uploadKey: string };
    server.uploadKeys.push(uploadKey);
    return json(201, { media: { id: `M-${uploadKey}`, status: "AWAITING_CONTENT" }, setVersion: 4 });
  }
  if (pathname.endsWith("/media")) {
    if (server.downAfterList) server.session = "down";
    return json(200, { ...LIST, items: server.items });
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

const calls = { getLeadSurvey: () => new Promise<never>(() => undefined), listWards: () => new Promise<never>(() => undefined) };

/**
 * The page as the staff workspace shows it: inside the session gate and the role gate of the layout, and in the
 * `Activity` with which Next hides a route that was left and shows it again on Back (the answer does both).
 */
async function openChecklist() {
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
  await screen.findByLabelText("Take photo");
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
  Object.assign(server, { session: "ok", tokenValid: true, gone: false, downAfterList: false, items: [], reads: 0, uploadKeys: [], sentBytes: [], view: VIEW, afterSave: null });
  tabDrafts.resetFor(null);
  router.replace.mockClear();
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
    await screen.findByText(outage);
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
function typed(group: ChecklistGroupPath, edits: Record<string, unknown>, created: string[] = []) {
  const key = checklistDraftKey({ userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "", group });
  tabDrafts.set(key, writeChecklistDraft(1, edits as never, created));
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
    expect(compared(5)).toEqual([["P2 · Risks", "Saved now: Loose railing", "Yours: Removed"]]);
  });

  it("compareView_hazardMovedToAnotherSpace_namesBoth", async () => {
    server.view = withHazard(P1);
    typed("safety", { [unitKey.hazard(HAZARD)]: hazard(null) });
    await openChecklist();
    expect(compared(5)).toEqual([["Risks", "Saved now: P1 · Loose railing", "Yours: Whole property · Loose railing"]]);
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
});
