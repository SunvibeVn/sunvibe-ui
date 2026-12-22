import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { UploadInput, UploadResult } from "../../services/media-upload-transport";
import type { MediaCreated, MediaCreateInput, MediaItem, MediaList } from "../../types";
import { createUploadQueue, type UploadQueueDeps } from "./media-upload-queue";

type Reply<T> = ApiResult<T> | { ok: false; kind: "aborted" };

const http = (status: number, code: string, field?: string, retryAfterSeconds?: number) =>
  ({
    ok: false,
    kind: "http",
    status,
    code,
    fieldErrors: field ? [{ field, message: "x" }] : [],
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  }) as const;

const created = (id: string, status: MediaItem["status"] = "AWAITING_CONTENT"): ApiResult<MediaCreated> => ({
  ok: true,
  status: 201,
  replayed: false,
  data: { media: { id, status }, setVersion: 1 },
});
const accepted = (id: string): UploadResult => ({
  ok: true,
  status: 202,
  replayed: false,
  data: { media: { id, status: "PROCESSING" }, setVersion: 2, historyEntry: null },
});

/** A scripted server: answers each create and upload in turn from the queues the test fills, else waits. */
function setup(overrides: Partial<UploadQueueDeps> = {}) {
  const creates: MediaCreateInput[] = [];
  const uploads: UploadInput[] = [];
  const createReplies: Array<Reply<MediaCreated> | Promise<Reply<MediaCreated>>> = [];
  const discarded: string[] = [];
  const hashed: number[] = [];
  let maxFileBytes: number | null = null;
  const uploadReplies: UploadResult[] = [];
  const lists: Array<MediaList | null> = [];
  const pageFailures: string[] = [];
  let keys = 0;
  let mediaIds = 0;
  const waiting: Array<() => void> = [];
  const deps: UploadQueueDeps = {
    checklistId: "C1",
    hash: async (file) => {
      hashed.push(file.size);
      return { hex: "a".repeat(64), base64: "qq==" };
    },
    create: (_checklistId, input) => {
      creates.push(input);
      const reply = createReplies.shift();
      if (reply) return Promise.resolve(reply as ApiResult<MediaCreated>);
      mediaIds += 1;
      return Promise.resolve(created(`M${mediaIds}`));
    },
    upload: (input) => {
      uploads.push(input);
      const reply = uploadReplies.shift();
      if (reply) return Promise.resolve(reply);
      return new Promise<UploadResult>((resolve) => waiting.push(() => resolve(accepted(input.mediaId))));
    },
    readList: async () => (lists.length > 0 ? (lists.shift() ?? null) : null),
    onPageFailure: (error) => pageFailures.push(error.kind),
    onAnswer: () => undefined,
    discard: (mediaId) => discarded.push(mediaId),
    maxFileBytes: () => maxFileBytes,
    newUploadKey: () => `K${(keys += 1)}`,
    now: () => Date.now(),
    onChange: () => undefined,
  };
  const queue = createUploadQueue({ ...deps, ...overrides });
  return {
    queue,
    creates,
    uploads,
    createReplies,
    uploadReplies,
    lists,
    pageFailures,
    discarded,
    hashed,
    setMaxFileBytes: (value: number | null) => {
      maxFileBytes = value;
    },
    finishUploads: () => {
      for (const done of waiting.splice(0)) done();
    },
    states: () => queue.rows().map((row) => row.state),
  };
}

const file = (size = 10) => new Blob([new Uint8Array(size)]);
const placement = { spaceId: null, category: "EXTERIOR_ACCESS" as const, caption: null };
const listWith = (item: MediaItem): MediaList => ({ checklistId: "C1", setVersion: 3, items: [item], notAcceptedItems: [], removedItems: [] });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("upload queue: SM-FE-01 and SM-FE-02 (SV-071)", () => {
  it("SM-FE-01: Upload again while the list lags sends the bytes to the row's own record named as the duplicate", async () => {
    const { queue, uploads, uploadReplies, createReplies, lists, states } = setup();
    uploadReplies.push({ ok: false, kind: "network" });
    // The list read after the lost PUT is older than the create: it has no M1 yet.
    lists.push({ checklistId: "C1", setVersion: 0, items: [], notAcceptedItems: [], removedItems: [] });
    queue.add([file()], placement);
    await settle();
    expect(queue.rows()[0]).toMatchObject({ state: "failed", mediaId: "M1", error: { kind: "upload-again" } });

    // The server still has M1 awaiting these bytes: a new photo of the same bytes is refused as its duplicate.
    createReplies.push({ ...http(409, "MEDIA_DUPLICATE_CONTENT"), fieldErrors: [{ field: "contentSha256", message: "x", allowedValues: ["M1"] }] });
    queue.againAsNew(queue.rows()[0].id);
    await settle();

    expect(uploads.map((input) => input.mediaId)).toEqual(["M1", "M1"]);
    expect(states()).toEqual(["uploading"]);
    expect(queue.rows()[0]).toMatchObject({ mediaId: "M1", error: null });
  });

  it("the same file picked again waits while the photo the user cancelled is still being removed", async () => {
    const { queue, creates, uploads, createReplies, uploadReplies, discarded, states } = setup();
    const duplicate = { ...http(409, "MEDIA_DUPLICATE_CONTENT"), fieldErrors: [{ field: "contentSha256", message: "x", allowedValues: ["M1"] }] };
    uploadReplies.push({ ok: false, kind: "network" });
    queue.add([file()], placement);
    await settle();
    queue.cancel(queue.rows()[0].id);
    expect(discarded).toEqual(["M1"]);

    // Picked again under another category: the server still has M1.
    createReplies.push(duplicate);
    queue.add([file()], { ...placement, category: "DETAIL" });
    await settle();
    expect(queue.rows()[0]).toMatchObject({ state: "queued", error: null });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(states()).toEqual(["uploading"]);
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K2", "K2"]);
    expect(uploads.at(-1)).toMatchObject({ mediaId: "M2" });
  });

  it("a photo that could not be removed is named as the duplicate once the waits are used up", async () => {
    const { queue, creates, createReplies, uploadReplies } = setup();
    const duplicate = { ...http(409, "MEDIA_DUPLICATE_CONTENT"), fieldErrors: [{ field: "contentSha256", message: "x", allowedValues: ["M1"] }] };
    uploadReplies.push({ ok: false, kind: "network" });
    queue.add([file()], placement);
    await settle();
    queue.cancel(queue.rows()[0].id);
    createReplies.push(duplicate, duplicate, duplicate, duplicate);
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(queue.rows()[0]).toMatchObject({ state: "failed", error: { kind: "duplicate", matchingMediaId: "M1" } });
    expect(creates).toHaveLength(5);
  });

  it("SM-FE-01: a duplicate of another photo still fails as a duplicate", async () => {
    const { queue, createReplies, uploads } = setup();
    createReplies.push({ ...http(409, "MEDIA_DUPLICATE_CONTENT"), fieldErrors: [{ field: "contentSha256", message: "x", allowedValues: ["M9"] }] });
    queue.add([file()], placement);
    await settle();
    expect(queue.rows()[0]).toMatchObject({ state: "failed", error: { kind: "duplicate", matchingMediaId: "M9" } });
    // Upload again of that row makes a new photo; the same duplicate is refused again, it is not adopted.
    createReplies.push({ ...http(409, "MEDIA_DUPLICATE_CONTENT"), fieldErrors: [{ field: "contentSha256", message: "x", allowedValues: ["M9"] }] });
    queue.againAsNew(queue.rows()[0].id);
    await settle();
    expect(queue.rows()[0]).toMatchObject({ state: "failed", error: { kind: "duplicate" } });
    expect(uploads).toHaveLength(0);
  });

  it("SM-FE-02: hashing or creating still running after a cancel counts toward the 3 at a time", async () => {
    const pending: Array<() => void> = [];
    let hashing = 0;
    let most = 0;
    const { queue, states } = setup({
      hash: () =>
        new Promise((resolve) => {
          hashing += 1;
          most = Math.max(most, hashing);
          pending.push(() => {
            hashing -= 1;
            resolve({ hex: "a".repeat(64), base64: "qq==" });
          });
        }),
    });
    queue.add([file(), file(), file()], placement);
    await settle();
    for (const row of queue.rows()) queue.cancel(row.id);
    queue.add([file(), file(), file()], placement);
    await settle();

    expect(hashing).toBe(3);
    expect(states()).toEqual(["waiting", "waiting", "waiting"]);

    pending.shift()?.();
    await settle();
    expect(states()).toEqual(["hashing", "waiting", "waiting"]);
    expect(most).toBe(3);
  });

  it("SM-FE-02: a create answering after its cancel holds its place until then, then gives the record back", async () => {
    let answerFirst: (() => void) | null = null;
    let calls = 0;
    const { queue, discarded, states } = setup({
      create: () => {
        calls += 1;
        if (calls === 1) return new Promise((resolve) => (answerFirst = () => resolve(created("M1"))));
        return Promise.resolve(created(`M${calls}`));
      },
    });
    queue.add([file(), file(), file(), file()], placement);
    await settle();
    expect(states()).toEqual(["creating", "uploading", "uploading", "waiting"]);

    queue.cancel(queue.rows()[0].id);
    await settle();
    // The cancelled create is still on its way: the fourth file keeps waiting.
    expect(states()).toEqual(["uploading", "uploading", "waiting"]);

    (answerFirst as (() => void) | null)?.();
    await settle();
    expect(discarded).toEqual(["M1"]);
    expect(states()).toEqual(["uploading", "uploading", "uploading"]);
  });
});

describe("upload queue (survey-media spec 6.2 Uploader; SM-27)", () => {
  it("eachFileOwnState: up to 3 at a time, each file with its own row, key and state", async () => {
    const { queue, creates, states } = setup();
    queue.add([file(), file(), file(), file()], placement);
    await settle();
    expect(states()).toEqual(["uploading", "uploading", "uploading", "waiting"]);
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K2", "K3"]);
    expect(new Set(queue.rows().map((row) => row.id)).size).toBe(4);
  });

  it("sends every key of the create: placement, category, caption, size and the hex hash", async () => {
    const { queue, creates } = setup();
    queue.add([file(1234)], { spaceId: "P1", category: "KITCHEN", caption: "Sink" });
    await settle();
    expect(creates[0]).toEqual({
      uploadKey: "K1",
      spaceId: "P1",
      category: "KITCHEN",
      caption: "Sink",
      sizeBytes: 1234,
      contentSha256: "a".repeat(64),
    });
  });

  it("failedFileNeverStopsOthers: a refused file fails alone, the next one starts", async () => {
    const { queue, createReplies, states } = setup();
    createReplies.push(http(409, "MEDIA_DUPLICATE_CONTENT", "contentSha256"));
    queue.add([file(), file(), file(), file()], placement);
    await settle();
    expect(states()).toEqual(["failed", "uploading", "uploading", "uploading"]);
    expect(queue.rows()[0].error).toMatchObject({ kind: "duplicate" });
  });

  it("neverReadyBeforeServerReady: an accepted upload is processing, never ready", async () => {
    const { queue, finishUploads, states } = setup();
    queue.add([file()], placement);
    await settle();
    finishUploads();
    await settle();
    expect(states()).toEqual(["processing"]);
    expect(queue.rows()[0].mediaId).toBe("M1");
  });

  it("a new uploadKey for every new photo, also for 'Upload again'", async () => {
    const { queue, createReplies, creates } = setup();
    createReplies.push(http(409, "MEDIA_UPLOAD_EXPIRED"));
    queue.add([file()], placement);
    await settle();
    queue.againAsNew(queue.rows()[0].id);
    await settle();
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K2"]);
  });

  it("limitPending_queues: a 409 MEDIA_LIMIT_REACHED on pending waits and creates again with the same key", async () => {
    const { queue, createReplies, creates, states } = setup();
    createReplies.push(http(409, "MEDIA_LIMIT_REACHED", "pending"));
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["queued"]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K1"]);
    expect(states()).toEqual(["uploading"]);
  });

  it("limit selected fails the file (100 photos)", async () => {
    const { queue, createReplies, states } = setup();
    createReplies.push(http(409, "MEDIA_LIMIT_REACHED", "selected"));
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["failed"]);
  });

  it("bodies429_queues: a 429 bodies on the PUT waits for Retry-After and sends again", async () => {
    const { queue, uploadReplies, uploads, states } = setup();
    uploadReplies.push(http(429, "RATE_LIMITED", "bodies", 7) as UploadResult);
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["queued"]);
    await vi.advanceTimersByTimeAsync(6_999);
    expect(uploads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(uploads).toHaveLength(2);
  });

  it("expensive429_holdsForHour: the whole queue holds until Retry-After, then goes on", async () => {
    const { queue, uploadReplies, uploads, creates } = setup();
    uploadReplies.push(http(429, "RATE_LIMITED", "expensive", 3_600) as UploadResult);
    queue.add([file()], placement);
    await settle();
    expect(queue.hold()).toMatchObject({ kind: "expensive", until: 3_600_000 });
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(3_599_000);
    expect(uploads).toHaveLength(1);
    expect(creates).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(queue.hold()).toBeNull();
    expect(uploads.length).toBeGreaterThanOrEqual(2);
  });

  it("intakePaused_holdsReadsRetries: a 503 MEDIA_INTAKE_PAUSED holds, reads the list and retries later", async () => {
    const { queue, createReplies, creates, lists } = setup();
    createReplies.push(http(503, "MEDIA_INTAKE_PAUSED", undefined, 30));
    lists.push(null);
    queue.add([file()], placement);
    await settle();
    expect(queue.hold()).toMatchObject({ kind: "intake-paused", until: 30_000 });
    expect(lists).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K1"]);
  });

  it("readOnly_stopsAndRereads: a 409 CHECKLIST_READ_ONLY stops every file not sent and asks for a checklist read", async () => {
    const { queue, createReplies, pageFailures, states } = setup();
    createReplies.push(http(409, "CHECKLIST_READ_ONLY"));
    queue.add([file(), file(), file(), file()], placement);
    await settle();
    expect(pageFailures).toEqual(["read-only"]);
    expect(queue.stopped()).toBe(true);
    expect(states().filter((state) => state === "stopped").length).toBeGreaterThanOrEqual(2);
    expect(queue.running()).toBe(false);
  });

  it("takeover required stops the queue the same way", async () => {
    const { queue, createReplies, pageFailures } = setup();
    createReplies.push(http(409, "CHECKLIST_TAKEOVER_REQUIRED"));
    queue.add([file()], placement);
    await settle();
    expect(pageFailures).toEqual(["takeover-required"]);
    expect(queue.stopped()).toBe(true);
  });

  it("networkErrorOnPut_readsListResendsOnlyIfAwaiting_backoff: 5, 15, 45 s, then 'Try again later'", async () => {
    const { queue, uploadReplies, uploads, lists, states } = setup();
    const awaiting = listWith({ id: "M1", status: "AWAITING_CONTENT" });
    for (let index = 0; index < 4; index += 1) {
      uploadReplies.push({ ok: false, kind: "network" });
      lists.push(awaiting);
    }
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["retrying"]);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(uploads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(uploads).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(uploads).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(uploads).toHaveLength(4);
    expect(states()).toEqual(["failed"]);
    expect(queue.rows()[0]).toMatchObject({ giveUp: true });
  });

  it("networkErrorOnPut_readsListResendsOnlyIfAwaiting_backoff: no resend when the server got the bytes", async () => {
    const { queue, uploadReplies, uploads, lists, states } = setup();
    uploadReplies.push({ ok: false, kind: "network" });
    lists.push(listWith({ id: "M1", status: "PROCESSING" }));
    queue.add([file()], placement);
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(uploads).toHaveLength(1);
    expect(states()).toEqual(["processing"]);
  });

  it("an expired photo after a lost connection needs a new upload", async () => {
    const { queue, uploadReplies, lists, states } = setup();
    uploadReplies.push({ ok: false, kind: "network" });
    lists.push(listWith({ id: "M1", status: "UPLOAD_EXPIRED" }));
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["failed"]);
    expect(queue.rows()[0].error).toMatchObject({ kind: "upload-again" });
  });

  it("a busy server keeps the file queued and tries again after Retry-After", async () => {
    const { queue, uploadReplies, uploads, states } = setup();
    uploadReplies.push(http(503, "MEDIA_SERVER_BUSY", undefined, 4) as UploadResult);
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["queued"]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(uploads).toHaveLength(2);
  });

  it("a create replay that already has the bytes does not upload again", async () => {
    const { queue, createReplies, uploads, states } = setup();
    createReplies.push(created("M9", "PROCESSING"));
    queue.add([file()], placement);
    await settle();
    expect(uploads).toHaveLength(0);
    expect(states()).toEqual(["processing"]);
  });

  it("a 404 is the page's failure (it leaves) and stops the queue", async () => {
    const { queue, createReplies, pageFailures } = setup();
    createReplies.push(http(404, "NOT_FOUND"));
    queue.add([file()], placement);
    await settle();
    expect(pageFailures).toEqual(["not-found"]);
    expect(queue.stopped()).toBe(true);
  });

  it.each([
    ["a sign-out", { ok: false, kind: "signed-out" }, "signed-out"],
    ["a 403", http(403, "ACCESS_DENIED"), "forbidden"],
  ] as const)("%s stops every file, the running ones too, and nothing starts by itself again", async (_what, reply, kind) => {
    const { queue, creates, uploads, createReplies, pageFailures, states } = setup();
    createReplies.push(created("M1"), reply);
    queue.add([file(), file(), file(), file()], placement);
    await settle();

    expect(states()).toEqual(["stopped", "stopped", "stopped", "stopped"]);
    expect(pageFailures).toEqual([kind]);
    const sent = [creates.length, uploads.length];
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([creates.length, uploads.length]).toEqual(sent);
  });

  it("a session that cannot be restored for now drops no file: they wait and go on with their records and keys (SV-191)", async () => {
    const { queue, creates, uploads, createReplies, uploadReplies, pageFailures, states, finishUploads } = setup();
    createReplies.push(created("A1"), { ok: false, kind: "unavailable" });
    uploadReplies.push({ ok: false, kind: "unavailable" });
    queue.add([file(), file(), file(), file()], placement);
    await settle();
    expect(states()).toEqual(["waiting", "waiting", "uploading", "waiting"]);
    expect(queue.rows().map((row) => row.error)).toEqual([null, null, null, null]);
    expect(queue.stopped()).toBe(false);
    expect(queue.running()).toBe(true);
    expect(pageFailures).toEqual([]);

    // Nothing is tried until the session is back; a file already on its way is left to finish.
    const sent = [creates.length, uploads.length];
    finishUploads();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([creates.length, uploads.length]).toEqual(sent);
    expect(states()).toEqual(["waiting", "waiting", "processing", "waiting"]);

    queue.sessionReturned();
    await settle();
    finishUploads();
    await settle();
    expect(states()).toEqual(["processing", "processing", "processing", "processing"]);
    // The first photo keeps its record, the second its key.
    expect(uploads.filter((input) => input.mediaId === "A1")).toHaveLength(2);
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K2", "K3", "K2", "K4"]);
  });

  it("a file added while the others wait for the session asks for it once more", async () => {
    const { queue, creates, createReplies, states } = setup();
    createReplies.push({ ok: false, kind: "unavailable" });
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["waiting"]);
    queue.add([file()], placement);
    await settle();
    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K1", "K2"]);
  });

  it("the session's return starts nothing in a queue that stopped for another reason", async () => {
    const { queue, creates, createReplies, states } = setup();
    createReplies.push(http(403, "ACCESS_DENIED"));
    queue.add([file()], placement);
    await settle();
    queue.sessionReturned();
    await settle();
    expect(states()).toEqual(["stopped"]);
    expect(creates).toHaveLength(1);
  });

  it("cancel aborts a running upload; dispose aborts everything", async () => {
    const { queue, uploads } = setup();
    queue.add([file(), file()], placement);
    await settle();
    queue.cancel(queue.rows()[0].id);
    expect(uploads[0].signal?.aborted).toBe(true);
    expect(queue.running()).toBe(true);
    queue.dispose();
    expect(uploads[1].signal?.aborted).toBe(true);
    expect(queue.running()).toBe(false);
  });

  it("a disposed queue takes no files (the page makes a new queue when it mounts again)", async () => {
    const { queue, creates } = setup();
    queue.dispose();
    queue.add([file()], placement);
    await settle();
    expect(creates).toHaveLength(0);
  });

  it("reports progress on its row", async () => {
    const { queue, uploads } = setup();
    queue.add([file(100)], placement);
    await settle();
    uploads[0].onProgress?.(40, 100);
    expect(queue.rows()[0].progress).toEqual({ sent: 40, total: 100 });
  });
});

describe("upload queue recovery (review fixes: the server record of a row)", () => {
  it("retry_resendsSameMediaWithoutNewCreate: 'Try again' after 'Try again later' sends the bytes of the same photo", async () => {
    const { queue, uploadReplies, uploads, creates, lists, states } = setup();
    const awaiting = listWith({ id: "M1", status: "AWAITING_CONTENT" });
    for (let index = 0; index < 4; index += 1) {
      uploadReplies.push({ ok: false, kind: "network" });
      lists.push(awaiting);
    }
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(states()).toEqual(["failed"]);
    queue.retry(queue.rows()[0].id);
    await settle();
    expect(creates).toHaveLength(1);
    expect(uploads).toHaveLength(5);
    expect(uploads[4].mediaId).toBe("M1");
  });

  it("cancelAfterCreate_discardsRecord: a cancelled row's own record awaiting content is given back", async () => {
    const { queue, discarded } = setup();
    queue.add([file()], placement);
    await settle();
    queue.cancel(queue.rows()[0].id);
    expect(discarded).toEqual(["M1"]);
  });

  it("cancelDuringCreate_discardsLateRecord: a create answering after the cancel is given back, never uploaded", async () => {
    const { queue, createReplies, uploads, discarded } = setup();
    let answer!: (reply: Reply<MediaCreated>) => void;
    createReplies.push(new Promise((resolve) => (answer = resolve)));
    queue.add([file()], placement);
    await settle();
    queue.cancel(queue.rows()[0].id);
    answer(created("M7"));
    await settle();
    expect(discarded).toEqual(["M7"]);
    expect(uploads).toHaveLength(0);
  });

  it("a stop (read-only) or a processing row gives nothing back", async () => {
    const { queue, createReplies, discarded, finishUploads } = setup();
    queue.add([file()], placement);
    await settle();
    finishUploads();
    await settle();
    queue.cancel(queue.rows()[0].id);
    createReplies.push(http(409, "CHECKLIST_READ_ONLY"));
    queue.add([file()], placement);
    await settle();
    expect(discarded).toEqual([]);
  });

  it("fileAboveMaxFileBytes_failsWithoutHashOrCreate: the server's announced limit refuses it locally", async () => {
    const { queue, creates, hashed, states, setMaxFileBytes } = setup();
    setMaxFileBytes(20);
    queue.add([file(21), file(20)], placement);
    await settle();
    expect(states()).toEqual(["failed", "uploading"]);
    expect(queue.rows()[0].error).toEqual({ kind: "too-large" });
    expect(hashed).toEqual([20]);
    expect(creates).toHaveLength(1);
  });
});

describe("upload queue: a lost answer to the create (SV-192)", () => {
  const NETWORK = { ok: false, kind: "network" } as const;

  it("networkErrorOnCreate_sameKeyBackoff: creates again with the same key after 5, 15 and 45 s", async () => {
    const { queue, createReplies, creates, uploads, states } = setup();
    createReplies.push(NETWORK, NETWORK, NETWORK);
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["retrying"]);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(creates).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(creates).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(creates).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(45_000);

    expect(creates.map((input) => input.uploadKey)).toEqual(["K1", "K1", "K1", "K1"]);
    expect(uploads).toHaveLength(1);
    expect(states()).toEqual(["uploading"]);
  });

  it("networkErrorOnCreate_replayGetsTheBytes: the record the lost create made receives the photo", async () => {
    const { queue, createReplies, uploads, finishUploads, states } = setup();
    createReplies.push(NETWORK, { ...created("M7"), status: 200 } as ApiResult<MediaCreated>);
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(uploads.map((input) => input.mediaId)).toEqual(["M7"]);
    finishUploads();
    await settle();
    expect(states()).toEqual(["processing"]);
  });

  it("networkErrorOnCreate_noFileOfTheBatchFails: twenty files over a 10 s outage all arrive with their own keys", async () => {
    let down = true;
    const keys: (string | null)[] = [];
    const { queue, finishUploads, states } = setup({
      create: (_checklistId, input) => {
        if (down) return Promise.resolve(NETWORK);
        keys.push(input.uploadKey);
        return Promise.resolve(created(`M-${input.uploadKey}`));
      },
    });
    queue.add(Array.from({ length: 20 }, () => file()), placement);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(states()).not.toContain("failed");
    down = false;
    for (let round = 0; round < 10; round += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      finishUploads();
    }
    await settle();
    expect(states()).toEqual(Array.from({ length: 20 }, () => "processing"));
    expect(new Set(keys).size).toBe(20);
  });

  it("networkErrorOnCreate_givesUpAfterTheWaits: a second round once the API answers a list, then 'Try again' keeps the key", async () => {
    const { queue, createReplies, creates, lists } = setup();
    createReplies.push(...Array.from({ length: 8 }, () => NETWORK));
    lists.push(listWith({ id: "M9", status: "READY" }), listWith({ id: "M9", status: "READY" }));
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(130_000);
    expect(queue.rows()[0]).toMatchObject({ state: "failed", giveUp: true, mediaId: null, error: { kind: "state-unknown" } });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(creates).toHaveLength(8);

    queue.retry(queue.rows()[0].id);
    await settle();
    expect(creates.map((input) => input.uploadKey)).toEqual(Array.from({ length: 9 }, () => "K1"));
    expect(queue.rows()[0]).toMatchObject({ state: "uploading", giveUp: false });
  });

  it("the waits of the bytes start fresh once the create was answered", async () => {
    const { queue, createReplies, uploadReplies, uploads, lists, states } = setup();
    createReplies.push(NETWORK, NETWORK, NETWORK);
    const awaiting = listWith({ id: "M1", status: "AWAITING_CONTENT" });
    uploadReplies.push(NETWORK);
    lists.push(awaiting);
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(65_000);
    expect(states()).toEqual(["retrying"]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(uploads).toHaveLength(2);
  });

  it("replayOfAnExpiredRecord_needsANewPhoto: a record that ran out while the connection was gone takes no bytes", async () => {
    const { queue, createReplies, uploads } = setup();
    createReplies.push(NETWORK, created("M7", "UPLOAD_EXPIRED"));
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(queue.rows()[0]).toMatchObject({ state: "failed", mediaId: "M7", error: { kind: "upload-again" } });
    expect(uploads).toHaveLength(0);
  });
});

describe("upload queue: the connection goes and returns (SV-195)", () => {
  const NETWORK = { ok: false, kind: "network" } as const;

  /** A server behind a connection the test cuts: every call fails, and no list can be read, while it is down. */
  function behindConnection(options: { cutBeforeBytes?: boolean } = {}) {
    let down = false;
    let reads = 0;
    const creates: (string | null)[] = [];
    const sent: string[] = [];
    const awaiting = new Map<string, MediaItem>();
    const harness = setup({
      create: async (_checklistId, input) => {
        creates.push(input.uploadKey);
        if (down) return NETWORK;
        awaiting.set(`M-${input.uploadKey}`, { id: `M-${input.uploadKey}`, status: "AWAITING_CONTENT" });
        return created(`M-${input.uploadKey}`);
      },
      upload: async (input) => {
        sent.push(input.mediaId);
        if (options.cutBeforeBytes && sent.length === 1) down = true;
        return down ? NETWORK : accepted(input.mediaId);
      },
      readList: async () => {
        reads += 1;
        return down ? null : { checklistId: "C1", setVersion: 3, items: [...awaiting.values()], notAcceptedItems: [], removedItems: [] };
      },
    });
    /** What the page tells the queue when a list read is answered. */
    const answered = () => {
      harness.queue.apiAnswered({ checklistId: "C1", setVersion: 3, items: [...awaiting.values()], notAcceptedItems: [], removedItems: [] });
    };
    return {
      ...harness,
      creates,
      sent,
      answered,
      reads: () => reads,
      cut: () => (down = true),
      restore: () => (down = false),
      serverHas: (id: string, status: MediaItem["status"]) => awaiting.set(id, { id, status }),
    };
  }

  it("waitsForTheConnection: once the waits are used up and no list can be read, the file waits instead of failing", async () => {
    const { queue, states, creates, cut } = behindConnection();
    cut();
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(states()).toEqual(["offline"]);
    expect(queue.rows()[0]).toMatchObject({ error: null, giveUp: false });
    expect(queue.running()).toBe(true);
    // It sends nothing on its own meanwhile.
    await vi.advanceTimersByTimeAsync(600_000);
    expect(creates).toHaveLength(4);
  });

  it("goesOnWhenTheApiAnswers: every waiting file is sent, with its own key, and none is lost", async () => {
    const { queue, states, creates, cut, restore, answered } = behindConnection();
    cut();
    queue.add(Array.from({ length: 5 }, () => file()), placement);
    await vi.advanceTimersByTimeAsync(140_000);
    expect(states()).toEqual(["offline", "offline", "offline", "offline", "offline"]);

    restore();
    answered();
    await settle();
    expect(states()).toEqual(["processing", "processing", "processing", "processing", "processing"]);
    expect(new Set(creates)).toEqual(new Set(["K1", "K2", "K3", "K4", "K5"]));
  });

  it("goesOnWhenTheApiAnswers: a photo whose bytes were lost is sent to its own record", async () => {
    const { queue, states, creates, sent, restore, answered } = behindConnection({ cutBeforeBytes: true });
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(140_000);
    expect(states()).toEqual(["offline"]);
    restore();
    answered();
    await settle();
    expect(states()).toEqual(["processing"]);
    expect(creates).toEqual(["K1"]);
    expect(new Set(sent)).toEqual(new Set(["M-K1"]));
  });

  it("aListAnswerLeavesTheWaitsAlone: a file between two waits keeps its backoff", async () => {
    const { queue, states, creates, cut, answered } = behindConnection();
    cut();
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["retrying"]);
    answered();
    await settle();
    expect(creates).toHaveLength(1);
  });

  it("online_goesOnAtOnce: the browser's online ends the waits, also of a file that gave up", async () => {
    const { queue, states, creates, cut, restore } = behindConnection();
    cut();
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["retrying"]);
    restore();
    queue.online();
    await settle();
    expect(states()).toEqual(["processing"]);
    expect(creates).toEqual(["K1", "K1"]);

    const other = setup();
    for (let index = 0; index < 4; index += 1) {
      other.uploadReplies.push(NETWORK);
      other.lists.push(listWith({ id: "M1", status: "AWAITING_CONTENT" }));
    }
    other.queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(other.queue.rows()[0]).toMatchObject({ state: "failed", giveUp: true });
    other.queue.online();
    await settle();
    expect(other.queue.rows()[0]).toMatchObject({ state: "uploading", giveUp: false, error: null });
    expect(other.creates).toHaveLength(1);
  });

  it("online_leavesRefusals: a refused file and a stopped queue stay as they are", async () => {
    const { queue, createReplies, creates, states } = setup();
    createReplies.push(http(409, "MEDIA_DUPLICATE_CONTENT", "contentSha256"));
    queue.add([file()], placement);
    await settle();
    createReplies.push(http(409, "CHECKLIST_READ_ONLY"));
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["failed", "stopped"]);
    queue.online();
    queue.apiAnswered(listWith({ id: "M1", status: "READY" }));
    await settle();
    expect(states()).toEqual(["failed", "stopped"]);
    expect(creates).toHaveLength(2);
  });

  it("retry: 'Try again' sends a waiting file now", async () => {
    const { queue, states, cut, restore } = behindConnection();
    cut();
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(70_000);
    restore();
    queue.retry(queue.rows()[0].id);
    await settle();
    expect(states()).toEqual(["processing"]);
  });

  it.each([
    ["PROCESSING", "processing", null],
    ["READY", "processing", null],
    ["UPLOAD_EXPIRED", "failed", { kind: "upload-again" }],
  ] as const)("resendsOnlyIfAwaiting: after an outage a photo the list says is %s is not sent again", async (status, state, error) => {
    const { queue, states, sent, restore, answered, serverHas, reads } = behindConnection({ cutBeforeBytes: true });
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(140_000);
    expect(states()).toEqual(["offline"]);
    const before = [sent.length, reads()];

    // The bytes of the lost answer did arrive (or the record ran out meanwhile).
    serverHas("M-K1", status);
    restore();
    answered();
    await settle();
    expect(queue.rows()[0]).toMatchObject({ state, error });
    // Neither the bytes nor another list read: the list just answered says it.
    expect([sent.length, reads()]).toEqual(before);
  });

  it("resendsOnlyIfAwaiting: on online the list is read first while it could not be read before", async () => {
    const { queue, states, sent, restore, serverHas } = behindConnection({ cutBeforeBytes: true });
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["retrying"]);
    expect(sent).toHaveLength(1);
    serverHas("M-K1", "PROCESSING");
    restore();
    queue.online();
    await settle();
    expect(states()).toEqual(["processing"]);
    expect(sent).toHaveLength(1);
  });

  it("an outage that ends during the last try: the list was never answered before, so the file gets another round", async () => {
    // The last create still fails, but the list read right after it is answered; the browser said no `online`.
    const { queue, createReplies, creates, lists, states, finishUploads } = setup();
    createReplies.push(NETWORK, NETWORK, NETWORK, NETWORK);
    lists.push(listWith({ id: "OTHER", status: "READY" }));
    queue.add([file()], placement);
    await vi.advanceTimersByTimeAsync(65_000);
    expect(creates).toHaveLength(5);
    finishUploads();
    await settle();
    expect(states()).toEqual(["processing"]);
  });

  it("a flapping connection does not send the same bytes for ever: 'Try again later' once they went out several times", async () => {
    const awaiting = listWith({ id: "M1", status: "AWAITING_CONTENT" });
    let sentTimes = 0;
    const { queue, states } = setup({
      upload: async (input) => {
        sentTimes += 1;
        input.onProgress?.(input.file.size, input.file.size);
        return NETWORK;
      },
      readList: async () => awaiting,
    });
    queue.add([file()], placement);
    for (let flap = 0; flap < 200; flap += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      queue.online();
      queue.apiAnswered(awaiting);
    }
    await vi.advanceTimersByTimeAsync(600_000);
    expect(states()).toEqual(["failed"]);
    expect(queue.rows()[0]).toMatchObject({ giveUp: true, error: { kind: "state-unknown" } });
    expect(sentTimes).toBe(5);

    // The user can still ask for more.
    queue.retry(queue.rows()[0].id);
    await settle();
    const asked = sentTimes;
    await vi.advanceTimersByTimeAsync(1_000);
    queue.online();
    await settle();
    expect(sentTimes).toBe(asked + 1);
    expect(states()).toEqual(["retrying"]);
  });

  it("a stop while the bytes are on their way: Try again looks first whether they arrived", async () => {
    const arrived = listWith({ id: "M1", status: "PROCESSING" });
    const { queue, uploads, states } = setup({ readList: async () => arrived });
    queue.add([file()], placement);
    await settle();
    expect(states()).toEqual(["uploading"]);
    queue.halt();
    expect(states()).toEqual(["stopped"]);
    queue.retry(queue.rows()[0].id);
    await settle();
    expect(states()).toEqual(["processing"]);
    expect(uploads).toHaveLength(1);
  });

  it("online events in a burst wake the waits once", async () => {
    const { queue, creates, cut } = behindConnection();
    cut();
    queue.add([file()], placement);
    await settle();
    for (let burst = 0; burst < 10; burst += 1) {
      queue.online();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(creates).toHaveLength(2);
  });

  it("halt: the page lost its access: every file stops, nothing wakes it, and the page is not told again", async () => {
    const { queue, states, creates, pageFailures, cut, restore, answered } = behindConnection();
    cut();
    queue.add([file(), file()], placement);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(states()).toEqual(["offline", "offline"]);
    const before = creates.length;
    queue.halt();
    restore();
    queue.online();
    answered();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(states()).toEqual(["stopped", "stopped"]);
    expect(creates).toHaveLength(before);
    expect(pageFailures).toEqual([]);
  });
});
