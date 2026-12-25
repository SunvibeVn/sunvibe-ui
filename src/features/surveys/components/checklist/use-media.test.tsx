import { act, render, renderHook } from "@testing-library/react";
import { Activity, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MediaList } from "../../types";

import { pageController, photoItem, photoList } from "./media-fixtures.test-support";
import { useMedia as useMediaAndRows } from "./use-media";

const api = vi.hoisted(() => ({ listMedia: vi.fn(), createMedia: vi.fn(), uploadMediaContent: vi.fn(), removeMedia: vi.fn() }));
vi.mock("../../services/media-api", async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));
const session = vi.hoisted((): { userId: string | null } => ({ userId: "" }));
vi.mock("@/features/auth/client", async (importOriginal) => ({ ...(await importOriginal<object>()), signedInUserId: () => session.userId }));
const images = vi.hoisted(() => ({ getMediaImage: vi.fn() }));
vi.mock("../../services/media-image-client", async (importOriginal) => ({ ...(await importOriginal<object>()), ...images }));
vi.mock("../../services/media-upload-transport", () => ({ uploadMediaContent: api.uploadMediaContent }));
vi.mock("../../lib/content-hash", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sha256OfBlob: () => Promise.resolve({ hex: "a".repeat(64), base64: "qq==" }),
}));

const NETWORK = { ok: false, kind: "network" } as const;
const answer = (list: MediaList) => ({ ok: true, status: 200, replayed: false, data: list }) as const;
const created = (id: string) => ({ ok: true, status: 201, replayed: false, data: { media: photoItem(id, "AWAITING_CONTENT"), setVersion: 3 } }) as const;
const accepted = (id: string) => ({ ok: true, status: 202, replayed: false, data: { media: photoItem(id, "PROCESSING"), setVersion: 3 } }) as const;
const placement = { spaceId: null, category: "DETAIL" as const, caption: null };
const photo = () => new Blob(["x"]);
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The controller and the uploader's rows as one value. */
function useMedia(page: Parameters<typeof useMediaAndRows>[0]) {
  const { media, rows } = useMediaAndRows(page);
  return { ...media, rows };
}

async function mounted() {
  const page = pageController();
  session.userId = page.userId;
  const hook = renderHook(() => useMedia(page));
  await advance(0);
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers();
  api.listMedia.mockReset().mockResolvedValue(answer(photoList()));
  api.createMedia.mockReset().mockResolvedValue(created("M1"));
  api.uploadMediaContent.mockReset().mockResolvedValue(accepted("M1"));
  api.removeMedia.mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: {} });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useMedia uploads (survey-media spec 6.2)", () => {
  it("reads the list, then creates and sends a picked file", async () => {
    const { result } = await mounted();
    expect(result.current.list?.setVersion).toBe(3);
    act(() => result.current.addFiles([photo()], placement));
    expect(result.current.uploading).toBe(true);
    await advance(0);
    expect(api.createMedia).toHaveBeenCalledTimes(1);
    expect(api.uploadMediaContent).toHaveBeenCalledTimes(1);
    expect(result.current.rows[0]).toMatchObject({ state: "processing", mediaId: "M1" });
    expect(result.current.uploading).toBe(false);
  });

  it("polls fast while a file is on its way", async () => {
    api.uploadMediaContent.mockReturnValue(new Promise(() => undefined));
    const { result } = await mounted();
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    const before = api.listMedia.mock.calls.length;
    await advance(3_000);
    expect(api.listMedia.mock.calls.length).toBe(before + 1);
  });

  it("stops every file when the page goes", async () => {
    let signal: AbortSignal | undefined;
    api.uploadMediaContent.mockImplementation((input: { signal?: AbortSignal }) => {
      signal = input.signal;
      return new Promise(() => undefined);
    });
    const { result, unmount } = await mounted();
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("keeps files picked without a category until they are dropped; the leave guard asks meanwhile (SV-194)", async () => {
    const { result } = await mounted();
    const files = [photo(), photo()];
    act(() => result.current.keepFiles([files[0]]));
    act(() => result.current.keepFiles([files[1]]));
    expect(result.current.kept).toEqual(files);
    expect(result.current.uploading).toBe(true);
    expect(api.createMedia).not.toHaveBeenCalled();

    act(() => result.current.dropKept());
    expect(result.current.kept).toEqual([]);
    expect(result.current.uploading).toBe(false);
  });

  it("leaves no file and no dead row behind a page Next keeps hidden", async () => {
    api.uploadMediaContent.mockReturnValue(new Promise(() => undefined));
    const page = pageController();
    let media!: ReturnType<typeof useMedia>;
    function Page() {
      // eslint-disable-next-line react-hooks/globals -- the test reads the hook from outside the page
      media = useMedia(page);
      return null;
    }
    const at = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Page />
      </Activity>
    );
    const { rerender } = render(at("visible"));
    await advance(0);
    act(() => {
      media.addFiles([photo()], placement);
      media.keepFiles([photo()]);
    });
    await advance(0);
    expect([media.rows.length, media.kept.length]).toEqual([1, 1]);

    rerender(at("hidden"));
    rerender(at("visible"));
    await advance(0);
    expect([media.rows.length, media.kept.length, media.uploading]).toEqual([0, 0, false]);
  });

  it("keeps the list on screen when a later read fails", async () => {
    const { result } = await mounted();
    api.listMedia.mockResolvedValue(NETWORK);
    act(() => result.current.reloadList());
    await advance(0);
    expect(result.current.list?.setVersion).toBe(3);
    expect(result.current.loadError).toBeNull();
  });
});

describe("useMedia: the connection goes and returns (SV-195)", () => {
  const cut = () => {
    api.listMedia.mockResolvedValue(NETWORK);
    api.createMedia.mockResolvedValue(NETWORK);
    api.uploadMediaContent.mockResolvedValue(NETWORK);
  };
  const restore = () => {
    api.listMedia.mockResolvedValue(answer(photoList({ items: [photoItem("M1", "AWAITING_CONTENT")] })));
    api.createMedia.mockResolvedValue(created("M1"));
    api.uploadMediaContent.mockResolvedValue(accepted("M1"));
  };

  it("sends the waiting file on its own once a list read is answered again", async () => {
    const { result } = await mounted();
    cut();
    act(() => result.current.addFiles([photo()], placement));
    await advance(70_000);
    expect(result.current.rows[0]).toMatchObject({ state: "offline" });
    expect(result.current.uploading).toBe(true);

    restore();
    await advance(15_000);
    expect(result.current.rows[0]).toMatchObject({ state: "processing", mediaId: "M1" });
    expect(new Set(api.createMedia.mock.calls.map(([, input]) => input.uploadKey)).size).toBe(1);
  });

  it("sends it at once on the browser's online", async () => {
    const { result } = await mounted();
    cut();
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "retrying" });
    restore();
    act(() => void window.dispatchEvent(new Event("online")));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "processing" });
  });

  it("a list that cannot be read never says the photo has to be uploaded again", async () => {
    const { result } = await mounted();
    // The create is answered, then the connection goes: the list on screen is older than the record.
    api.listMedia.mockResolvedValue(NETWORK);
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "retrying", mediaId: "M1", error: { kind: "state-unknown" } });
  });

  it("retryAll sends every file again: a lost one with its key, an expired one as a new photo", async () => {
    const { result } = await mounted();
    api.createMedia.mockResolvedValueOnce({ ok: false, kind: "http", status: 500, fieldErrors: [] });
    api.createMedia.mockResolvedValueOnce(created("M2"));
    api.uploadMediaContent.mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "MEDIA_UPLOAD_EXPIRED", fieldErrors: [] });
    act(() => result.current.addFiles([photo(), photo()], placement));
    await advance(0);
    expect(result.current.rows.map((row) => row.state)).toEqual(["failed", "failed"]);
    const [lost, expired] = result.current.rows.map((row) => row.uploadKey);

    api.createMedia.mockClear();
    act(() => result.current.retryAll());
    await advance(0);
    expect(result.current.rows.map((row) => row.state)).toEqual(["processing", "processing"]);
    const keys = api.createMedia.mock.calls.map(([, input]) => input.uploadKey);
    expect(keys[0]).toBe(lost);
    expect(keys[1]).not.toBe(expired);
  });

  it("does nothing on online once the page is gone", async () => {
    const { result, unmount } = await mounted();
    cut();
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    const listeners = vi.spyOn(window, "removeEventListener");
    unmount();
    expect(listeners).toHaveBeenCalledWith("online", expect.any(Function));
    listeners.mockRestore();
    const calls = api.createMedia.mock.calls.length;
    window.dispatchEvent(new Event("online"));
    await advance(1_000);
    expect(api.createMedia.mock.calls.length).toBe(calls);
  });

  it("does not send the bytes again once the list says they arrived", async () => {
    const { result } = await mounted();
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    api.listMedia.mockResolvedValue(NETWORK);
    act(() => result.current.addFiles([photo()], placement));
    await advance(70_000);
    expect(result.current.rows[0]).toMatchObject({ state: "offline", mediaId: "M1" });
    const sent = api.uploadMediaContent.mock.calls.length;

    api.listMedia.mockResolvedValue(answer(photoList({ setVersion: 4, items: [photoItem("M1", "PROCESSING")] })));
    await advance(15_000);
    expect(result.current.rows[0]).toMatchObject({ state: "processing" });
    expect(api.uploadMediaContent.mock.calls.length).toBe(sent);
  });

  it("a 403 on the photo list goes to the page, stops the files, and is not asked again every few seconds", async () => {
    const fail = vi.fn();
    // The list on screen holds a photo that still waits for its bytes.
    api.listMedia.mockResolvedValue(answer(photoList({ setVersion: 4, items: [photoItem("M1", "AWAITING_CONTENT")] })));
    const { result } = renderHook(() => {
      const [accessLost, setAccessLost] = useState(0);
      return useMedia(
        pageController({
          accessLost,
          fail: (error) => {
            fail(error.kind);
            setAccessLost((count) => count + 1);
            return Promise.resolve(true);
          },
        }),
      );
    });
    await advance(0);
    expect(result.current.list?.items).toHaveLength(1);
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    api.listMedia.mockResolvedValue({ ok: false, kind: "http", status: 403, code: "ACCESS_DENIED", fieldErrors: [] });
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(fail).toHaveBeenCalledWith("forbidden");
    expect(result.current.rows[0]).toMatchObject({ state: "stopped" });

    const calls = api.listMedia.mock.calls.length;
    await advance(600_000);
    // The idle rate of a visible page, one a minute; not every 3 or 15 s.
    expect(api.listMedia.mock.calls.length - calls).toBeLessThanOrEqual(10);
    expect(api.uploadMediaContent).toHaveBeenCalledTimes(1);
  });

  it("a photo cancelled without a connection is removed once the connection is back", async () => {
    const { result } = await mounted();
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    api.listMedia.mockResolvedValue(NETWORK);
    api.removeMedia.mockResolvedValue(NETWORK);
    act(() => result.current.addFiles([photo()], placement));
    await advance(70_000);
    expect(result.current.rows[0]).toMatchObject({ state: "offline", mediaId: "M1" });
    act(() => result.current.cancelRow(result.current.rows[0].id));
    await advance(120_000);
    expect(result.current.rows).toEqual([]);
    expect(api.removeMedia).toHaveBeenCalledTimes(1);

    // Its bytes had arrived after all: the user had cancelled it all the same.
    api.removeMedia.mockResolvedValue({ ok: true, status: 200, replayed: false, data: {} });
    api.listMedia.mockResolvedValue(answer(photoList({ setVersion: 4, items: [photoItem("M1", "PROCESSING")] })));
    await advance(60_000);
    expect(api.removeMedia).toHaveBeenCalledTimes(2);
    expect(api.removeMedia).toHaveBeenLastCalledWith("M1", { correction: null });
    await advance(120_000);
    expect(api.removeMedia).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a server that is starting again is asked again, five times at most", 503, 5],
    ["too many requests is asked again, five times at most", 429, 5],
    ["a refused removal is not", 409, 1],
  ])("a cancelled photo: %s", async (_name, status, times) => {
    const { result } = await mounted();
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    api.removeMedia.mockResolvedValue({ ok: false, kind: "http", status, code: null, fieldErrors: [] });
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    act(() => result.current.cancelRow(result.current.rows[0].id));
    await advance(1_200_000);
    expect(api.removeMedia).toHaveBeenCalledTimes(times);
  });

  /** Photos whose bytes wait on the network, then cancelled in one go. */
  async function cancelMany(count: number) {
    let next = 0;
    api.createMedia.mockImplementation(() => Promise.resolve(created(`M${++next}`)));
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    const hook = await mounted();
    act(() => hook.result.current.addFiles(Array.from({ length: count }, photo), placement));
    await advance(0);
    await advance(0);
    const rows = hook.result.current.rows;
    expect(rows.every((row) => row.mediaId !== null)).toBe(true);
    return { ...hook, cancelAll: () => act(() => rows.forEach((row) => hook.result.current.cancelRow(row.id))) };
  }
  const TAKEN = { ok: true, status: 200, replayed: false, data: {} };

  it("cancelledPhotos_goBackOneAfterTheOther_alsoWhenThePageIsLeftMeanwhile", async () => {
    const { cancelAll, unmount } = await cancelMany(12);
    let [running, most] = [0, 0];
    api.removeMedia.mockImplementation(async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 100));
      running -= 1;
      return TAKEN;
    });
    cancelAll();
    await advance(450);
    unmount();
    await advance(3_000);
    expect(most).toBe(1);
    expect(api.removeMedia.mock.calls.map(([id]) => id).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `M${i + 1}`).sort());
  });

  it("cancelledPhotos_anotherSignIn_theRestIsNotSentUnderIt", async () => {
    const { cancelAll } = await cancelMany(3);
    let answer: (value: unknown) => void = () => undefined;
    api.removeMedia.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    cancelAll();
    session.userId = "someone-else";
    await act(async () => answer(TAKEN));
    await advance(3_000);
    expect(api.removeMedia).toHaveBeenCalledTimes(1);
  });

  it("cancelledPhotos_noSessionForNow_areKept_andGoOnceItIsBack", async () => {
    const { cancelAll, result } = await cancelMany(3);
    const user = session.userId;
    session.userId = null;
    api.removeMedia.mockResolvedValue(TAKEN);
    cancelAll();
    await advance(1_000);
    expect(api.removeMedia).not.toHaveBeenCalled();
    session.userId = user;
    act(() => result.current.reloadList());
    await advance(100);
    expect(api.removeMedia.mock.calls.map(([id]) => id).sort()).toEqual(["M1", "M2", "M3"]);
  });

  it("cancelledPhotos_theServerStaysBusy_noneIsGivenUp", async () => {
    const { cancelAll } = await cancelMany(2);
    api.removeMedia.mockResolvedValue({ ok: false, kind: "http", status: 503, code: "CHANGE_IN_PROGRESS", fieldErrors: [], retryAfterSeconds: 2 });
    cancelAll();
    await advance(120_000);
    api.removeMedia.mockClear();
    api.removeMedia.mockResolvedValue(TAKEN);
    await advance(120_000);
    expect(api.removeMedia.mock.calls.map(([id]) => id).sort()).toEqual(["M1", "M2"]);
  });

  it("cancelledPhotos_aLongRetryAfter_isWaitedFor", async () => {
    const { cancelAll } = await cancelMany(1);
    api.removeMedia.mockResolvedValueOnce({ ok: false, kind: "http", status: 429, code: "RATE_LIMITED", fieldErrors: [], retryAfterSeconds: 300 }).mockResolvedValue(TAKEN);
    cancelAll();
    await advance(295_000);
    expect(api.removeMedia).toHaveBeenCalledTimes(1);
    await advance(120_000);
    expect(api.removeMedia).toHaveBeenCalledTimes(2);
  });

  it("cancelledPhotos_aBusyServer_isAskedAgainAfterItsRetryAfter_andNoPhotoIsLeft", async () => {
    const { cancelAll } = await cancelMany(3);
    api.removeMedia.mockResolvedValueOnce({ ok: false, kind: "http", status: 429, code: "RATE_LIMITED", fieldErrors: [], retryAfterSeconds: 2 }).mockResolvedValue(TAKEN);
    cancelAll();
    await advance(1_900);
    expect(api.removeMedia).toHaveBeenCalledTimes(1);
    await advance(200);
    const ids = api.removeMedia.mock.calls.map(([id]) => id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(3);
    expect(ids[1]).toBe(ids[0]);
  });

  it("a list older than the screen does not say a photo is missing", async () => {
    const { result } = await mounted();
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    // Answered before the photo was created, and older than the list on screen: the screen keeps its own.
    api.listMedia.mockResolvedValue(answer(photoList({ setVersion: 2 })));
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "retrying", mediaId: "M1" });
  });

  it("the leave guard keeps asking for a failed file while the intake is paused", async () => {
    const { result } = await mounted();
    api.createMedia.mockResolvedValueOnce({ ok: false, kind: "http", status: 500, fieldErrors: [] });
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    api.listMedia.mockResolvedValue(answer(photoList({ setVersion: 4, uploadEnabled: false, intakePaused: true })));
    act(() => result.current.reloadList());
    await advance(0);
    expect(result.current.model).toMatchObject({ canUpload: false, intakePaused: true });
    expect(result.current.uploading).toBe(true);
  });

  it("a page that lost its access stops every file, and online does not send them", async () => {
    const page = pageController();
    const { result, rerender } = renderHook((props: typeof page) => useMedia(props), { initialProps: page });
    await advance(0);
    cut();
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "retrying" });

    // The page counts every 403 and 404 (`use-checklist`).
    rerender({ ...page, accessLost: 1 });
    expect(result.current.rows[0]).toMatchObject({ state: "stopped" });
    const calls = api.createMedia.mock.calls.length;
    restore();
    act(() => void window.dispatchEvent(new Event("online")));
    await advance(120_000);
    expect(api.createMedia.mock.calls.length).toBe(calls);
  });

  it("a 403 of any checklist call drops what only a viewer with canHold sees, before the list is read again (SV-074 d)", async () => {
    const held = {
      ...photoItem("M1", "READY"),
      caption: "Front gate",
      contentAvailable: true,
      held: { at: "2026-11-03T02:00:00Z", byName: "Ann Admin", byUserId: "U-ADMIN", reason: "SECURITY_INCIDENT" as const },
    };
    api.listMedia.mockResolvedValue(answer(photoList({ canHold: true, items: [held] })));
    const page = pageController();
    const { result, rerender } = renderHook((props: typeof page) => useMedia(props), { initialProps: page });
    await advance(0);
    expect(result.current.list?.items?.[0]).toMatchObject({ caption: "Front gate", held: { byName: "Ann Admin" } });
    const reads = api.listMedia.mock.calls.length;

    rerender({ ...page, accessLost: 1 });
    expect(result.current.list).toMatchObject({ canHold: false, items: [{ caption: null, held: { byName: null, reason: null } }] });
    expect(api.listMedia.mock.calls.length).toBe(reads);
  });

  it("a list read sent before the 403 does not bring the held details back: it is read again (SV-074 d)", async () => {
    const held = {
      ...photoItem("M1", "READY"),
      caption: "Front gate",
      contentAvailable: true,
      held: { at: "2026-11-03T02:00:00Z", byName: "Ann Admin", byUserId: "U-ADMIN", reason: "SECURITY_INCIDENT" as const },
    };
    const before = answer(photoList({ canHold: true, items: [held] }));
    const lands: ((value: typeof before) => void)[] = [];
    api.listMedia.mockResolvedValueOnce(before);
    const page = pageController();
    const { result, rerender } = renderHook((props: typeof page) => useMedia(props), { initialProps: page });
    await advance(0);
    api.listMedia.mockImplementation(() => new Promise((resolve) => lands.push(resolve as never)));
    await advance(60_000);
    expect(lands).toHaveLength(1);

    rerender({ ...page, accessLost: 1 });
    lands[0](before);
    await advance(0);
    expect(result.current.list).toMatchObject({ canHold: false, items: [{ caption: null, held: { byName: null } }] });
    expect(lands).toHaveLength(2);

    // The read sent after the refusal is the one that says what the viewer may see.
    lands[1](before);
    await advance(0);
    expect(result.current.list).toMatchObject({ canHold: true, items: [{ caption: "Front gate" }] });
    expect(lands).toHaveLength(2);
  });

  it("canHold is gone: the match of another visit goes with it, and is asked for again (SV-074)", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test/1", revokeObjectURL: vi.fn() }));
    images.getMediaImage.mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: new Blob(["x"], { type: "image/jpeg" }) });
    api.listMedia.mockResolvedValueOnce(answer(photoList({ canHold: true })));
    const { result } = await mounted();
    act(() => {
      result.current.retainImage("OTHER");
      result.current.requestImage("OTHER", "thumbnail", { otherVisit: true });
    });
    await advance(0);
    expect(result.current.image("OTHER", "thumbnail")).toEqual({ state: "ready", url: "blob:test/1" });

    api.listMedia.mockResolvedValue(answer(photoList({ canHold: false })));
    act(() => result.current.reloadList());
    await advance(0);
    expect(result.current.list?.canHold).toBe(false);
    expect(result.current.image("OTHER", "thumbnail")).toBeUndefined();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("two list reads at once: the older one does not bring back what the newer one took away (SV-074)", async () => {
    const held = {
      ...photoItem("M9", "READY"),
      caption: "Front gate",
      contentAvailable: true,
      held: { at: "2026-11-03T02:00:00Z", byName: "Ann Admin", byUserId: "U-ADMIN", reason: "SECURITY_INCIDENT" as const },
    };
    const allowed = answer(photoList({ canHold: true, items: [held] }));
    const refused = answer(photoList({ canHold: false, items: [{ ...held, caption: null, captionHidden: true, contentAvailable: false, held: { at: held.held.at } }] }));
    const lands: ((value: typeof allowed) => void)[] = [];
    api.listMedia.mockResolvedValueOnce(allowed);
    const { result } = await mounted();
    expect(result.current.list?.items?.[0]).toMatchObject({ caption: "Front gate" });

    // The poll of the minute is on its way when a file that lost its answer asks for the list as well.
    api.listMedia.mockImplementation(() => new Promise((resolve) => lands.push(resolve as never)));
    await advance(60_000);
    api.uploadMediaContent.mockResolvedValue(NETWORK);
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(lands).toHaveLength(2);

    lands[1](refused);
    await advance(0);
    expect(result.current.list?.items?.[0]).toMatchObject({ caption: null });
    // Same versions, so nothing else says that this answer is the older one.
    lands[0](allowed);
    await advance(0);
    expect(result.current.list).toMatchObject({ canHold: false, items: [{ caption: null }] });
    expect(lands).toHaveLength(3);
    lands[2](refused);
    await advance(0);
    expect(result.current.list).toMatchObject({ canHold: false, items: [{ caption: null }] });
  });

  it("the leave guard also asks for a file that failed and exists only here, not for one the server refused", async () => {
    const { result } = await mounted();
    api.createMedia.mockResolvedValueOnce({ ok: false, kind: "http", status: 500, fieldErrors: [] });
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "failed" });
    expect(result.current.uploading).toBe(true);
    act(() => result.current.cancelRow(result.current.rows[0].id));
    expect(result.current.uploading).toBe(false);

    api.createMedia.mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "MEDIA_DUPLICATE_CONTENT", fieldErrors: [] });
    act(() => result.current.addFiles([photo()], placement));
    await advance(0);
    expect(result.current.rows[0]).toMatchObject({ state: "failed" });
    expect(result.current.uploading).toBe(false);
  });
});

// SV-267: the photos wait up to a minute when a change of the checklist meets a list read that is already on its way.
describe("useMedia, a change while the list is being read (SV-267)", () => {
  /** The page, with the idle poll of the first minute on its way and not answered yet. */
  async function pollOnItsWay() {
    const before = pageController();
    const hook = renderHook(({ page }) => useMedia(page), { initialProps: { page: before } });
    await advance(0);
    let arrive!: (list: MediaList) => void;
    api.listMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = (list) => resolve(answer(list)))));
    await advance(60_000);
    expect(api.listMedia).toHaveBeenCalledTimes(2);
    return { ...hook, before, answerPoll: (list: MediaList) => act(async () => arrive(list)) };
  }

  it("mediaList_checklistTakenOverMeanwhile_isReadAgainAtOnce", async () => {
    const { rerender, before, answerPoll } = await pollOnItsWay();
    const version = (photoList().basis?.checklistVersion ?? 0) + 1;
    api.listMedia.mockResolvedValue(answer({ ...photoList(), basis: { ...photoList().basis, checklistVersion: version } }));
    rerender({ page: { ...before, view: { ...before.view, version } } });
    // The answer was made before the takeover: it is older than the checklist on screen and is not applied.
    await answerPoll(photoList());
    await advance(1_000);
    expect(api.listMedia).toHaveBeenCalledTimes(3);
    await advance(10_000);
    expect(api.listMedia).toHaveBeenCalledTimes(3);
  });

  it("mediaList_checklistTakenOverDuringTheFirstRead_isReadAgainAtOnce", async () => {
    const page = pageController();
    let arrive!: (list: MediaList) => void;
    api.listMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = (list) => resolve(answer(list)))));
    const { result, rerender } = renderHook(({ page: shown }) => useMedia(shown), { initialProps: { page } });
    await advance(0);
    const version = (photoList().basis?.checklistVersion ?? 0) + 1;
    const taken = { ...photoList(), basis: { ...photoList().basis, checklistVersion: version } };
    api.listMedia.mockResolvedValue(answer(taken));
    rerender({ page: { ...page, view: { ...page.view, version } } });
    await act(async () => arrive(photoList()));
    await advance(1_000);
    expect(result.current.list).toEqual(taken);
    await advance(10_000);
    expect(api.listMedia).toHaveBeenCalledTimes(2);
  });

  it("mediaList_serverKeepsAnsweringAnOlderList_isNotAskedInALoop", async () => {
    const page = pageController();
    const version = (photoList().basis?.checklistVersion ?? 0) + 1;
    renderHook(() => useMedia({ ...page, view: { ...page.view, version } }));
    await advance(10_000);
    expect(api.listMedia).toHaveBeenCalledTimes(1);
  });
});
