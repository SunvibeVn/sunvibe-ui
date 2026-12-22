import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireRole, RequireSession } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import { A, emptyContent, viewOf } from "../../lib/checklist/fixtures.test-support";
import type { MediaItem, MediaList } from "../../types";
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
 * that the user no longer sees the lead.
 */
const server = { session: "ok" as "ok" | "down" | "over", tokenValid: true, gone: false, downAfterList: false, items: [] as MediaItem[], reads: 0, uploadKeys: [] as string[], sentBytes: [] as string[] };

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
  server.reads += 1;
  return json(200, VIEW);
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

/** The page as the staff workspace shows it: inside the session gate and the role gate. */
async function openChecklist() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequireSession texts={englishSessionTexts}>
        <RequireRole anyOf={["SALE"]}>
          <SurveyCallsProvider value={calls}>
            <ChecklistPage leadId={VIEW.leadId ?? ""} checklistId={VIEW.id ?? ""} />
          </SurveyCallsProvider>
        </RequireRole>
      </RequireSession>
    </NextIntlClientProvider>,
  );
  await screen.findByLabelText("Take photo");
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
  Object.assign(server, { session: "ok", tokenValid: true, gone: false, downAfterList: false, items: [], reads: 0, uploadKeys: [], sentBytes: [] });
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
