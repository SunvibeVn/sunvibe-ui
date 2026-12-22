import type { ApiResult } from "@/features/auth/client";

import type { UploadInput, UploadResult } from "../../services/media-upload-transport";
import type { MediaCategory, MediaCreated, MediaCreateInput, MediaList } from "../../types";
import { contentDigestHeader, type ContentHash } from "../content-hash";
import { type MediaUiError, toMediaUiError } from "../media-ui-error";

// The uploader queue of the Photos panel (survey-media spec 6.2 Uploader, 6.3; SM-27): each picked file is its own row
// with its own `uploadKey` (a new one for every new photo, never reused), hashed, created, then its bytes sent; up to 3
// at a time. A failed file fails alone. Some refusals wait instead of failing: MEDIA_LIMIT_REACHED `pending` and 429
// `bodies` queue the file, a busy server retries later, 429 `expensive` holds the whole queue for the hour, 503
// MEDIA_INTAKE_PAUSED holds it, reads the list and retries. A read-only or takeover-required checklist stops the queue
// and the page reads the checklist again. A network error on the content PUT is "state unknown": the list says whether
// the bytes arrived; only a photo still awaiting content is sent again, after 5, 15 and 45 s, then "Try again later".
// A network error on the create is "state unknown" too: the record may exist, so the same `uploadKey` goes again after
// the same waits, and the server answers it with that record (SV-192). Once the waits are used up, a queue that cannot
// even read the list has no connection: the file waits for it (`offline`) and goes on by itself when a list read is
// answered or the browser says `online` (SV-195). Bytes whose answer was lost never go again before a list was read,
// and by themselves they go again only so often (`MAX_RESENT_TIMES`).

export const MAX_PARALLEL_UPLOADS = 3;
/** The waits before sending again after a state-unknown answer (spec 6.2). */
export const UNKNOWN_BACKOFF_MS = [5_000, 15_000, 45_000] as const;
/** How many times a file's bytes may be spent before only "Try again" sends them (mobile data on a flapping link). */
const MAX_RESENT_TIMES = 5;
/** `online` events closer together than this are one: a flapping link does not beat the first wait. */
const ONLINE_COOLDOWN_MS = UNKNOWN_BACKOFF_MS[0];
const PENDING_RETRY_MS = 15_000;
const BODIES_RETRY_MS = 5_000;
const BUSY_RETRY_MS = 15_000;
const PAUSED_RETRY_MS = 60_000;
const EXPENSIVE_HOLD_MS = 3_600_000;

export type UploadPlacement = { spaceId: string | null; category: MediaCategory; caption: string | null };

export type UploadRowState =
  /** Waiting for a free place in the queue. */
  | "waiting"
  | "hashing"
  | "creating"
  | "uploading"
  /** State unknown: the list is being read to learn whether the bytes arrived. */
  | "checking"
  /** Waiting before it is sent again after a state-unknown answer. */
  | "retrying"
  /** The waits are used up and the list cannot be read either: it goes on once the connection is back (SV-195). */
  | "offline"
  /** Waiting for the server: pending limit, busy body slots or store. */
  | "queued"
  /** The server has the bytes; the list says how it ends (never shown ready before the server says READY). */
  | "processing"
  | "failed"
  /** The queue stopped (read-only, takeover required, the checklist gone or the session ended). */
  | "stopped";

export type UploadRow = {
  id: string;
  placement: UploadPlacement;
  sizeBytes: number;
  uploadKey: string;
  mediaId: string | null;
  state: UploadRowState;
  progress: { sent: number; total: number } | null;
  error: MediaUiError | null;
  /** After the last state-unknown wait: "Try again later". */
  giveUp: boolean;
};

export type QueueHold = { kind: "expensive" | "intake-paused"; until: number };

export type UploadQueueDeps = {
  checklistId: string;
  hash(file: Blob): Promise<ContentHash>;
  create(checklistId: string, input: MediaCreateInput): Promise<ApiResult<MediaCreated>>;
  upload(input: UploadInput): Promise<UploadResult>;
  /**
   * Reads the photo list again (the page applies it by its ordering rule) and answers the list then on screen; null when
   * it could not be read, never the older list still shown: that one may not know the newest record yet.
   */
  readList(): Promise<MediaList | null>;
  /** A refusal the page answers itself: read-only and takeover required re-read the checklist, 404 leaves. */
  onPageFailure(error: MediaUiError): void;
  /** A create or upload answered with this set version: the page reads the list soon. */
  onAnswer(setVersion: number | undefined): void;
  /**
   * The user cancelled a row whose photo record exists (or whose create answered after the cancel): the page removes
   * the record, so it neither holds a place nor refuses the same file as a duplicate (A-16). Not a photo the list on
   * screen already shows with its bytes; one whose bytes arrived unseen is removed too, the user cancelled it.
   */
  discard(mediaId: string): void;
  /** The largest file the server takes (`limits.maxFileBytes` of the list), or null while unknown. */
  maxFileBytes(): number | null;
  newUploadKey(): string;
  now(): number;
  onChange(): void;
};

type Row = UploadRow & {
  file: Blob;
  hash: ContentHash | null;
  controller: AbortController | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  unknownAttempts: number;
  /** The bytes were sent and no list could be read since: whether they arrived is looked up before they go again. */
  unverified: boolean;
  /** A list was answered while this file kept failing, so the connection is not what stops it. */
  heard: boolean;
  /** Bytes sent without an answer since the user last asked for this file. */
  spentBytes: number;
  /** Cancelled by the user: a create answering later gives its record back. */
  cancelled: boolean;
  /**
   * "Upload again" of a row that had a record: that record. When the list lagged, it may still await these very bytes,
   * and the server then refuses the new photo as its duplicate; the row sends the bytes to it instead (SM-FE-01).
   */
  replaces: string | null;
};

/** The states of a file still on its way (the leave guard and the poll rate follow them). */
export const RUNNING: ReadonlySet<UploadRowState> = new Set([
  "waiting",
  "hashing",
  "creating",
  "uploading",
  "checking",
  "retrying",
  "offline",
  "queued",
]);
/** Refusals that stop the whole queue and go to the page. */
const STOPS: ReadonlySet<MediaUiError["kind"]> = new Set([
  "read-only",
  "takeover-required",
  "not-found",
  "forbidden",
  "signed-out",
  "surveyor-ineligible",
]);

const secondsOr = (error: MediaUiError, fallbackMs: number): number =>
  error.retryAfterSeconds !== undefined && error.retryAfterSeconds > 0 ? error.retryAfterSeconds * 1000 : fallbackMs;

export function createUploadQueue(deps: UploadQueueDeps) {
  let rows: Row[] = [];
  let snapshot: readonly UploadRow[] = [];
  /** A call was not sent because the session cannot be restored for now: nothing starts until it is back (SV-191). */
  let sessionLost = false;
  let holdState: QueueHold | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let isStopped = false;
  let disposed = false;
  let nextId = 0;
  let lastOnline = Number.NEGATIVE_INFINITY;
  /**
   * The runs on their way, cancelled rows' included: a hash or a create cannot be stopped, so a row taken off still
   * holds its place until its work ends (at most 3 files read or sent at a time, SM-FE-02).
   */
  let inFlight = 0;
  /** The records given back (`discard`): their removal may still be on its way when the same file is picked again. */
  const givenBack = new Set<string>();

  const publish = () => {
    snapshot = rows.map(({ id, placement, sizeBytes, uploadKey, mediaId, state, progress, error, giveUp }) => ({
      id,
      placement,
      sizeBytes,
      uploadKey,
      mediaId,
      state,
      progress,
      error,
      giveUp,
    }));
    deps.onChange();
  };

  const alive = (row: Row, state: UploadRowState): boolean => !disposed && rows.includes(row) && row.state === state;

  const set = (row: Row, patch: Partial<Row>) => {
    Object.assign(row, patch);
    publish();
  };

  function wait(row: Row, state: "queued" | "retrying", ms: number, error: MediaUiError | null) {
    clearTimeout(row.timer);
    set(row, { state, error, progress: null, controller: null });
    row.timer = setTimeout(() => {
      if (!alive(row, state)) return;
      set(row, { state: "waiting" });
      pump();
    }, ms);
  }

  function holdQueue(kind: QueueHold["kind"], ms: number) {
    const until = deps.now() + ms;
    if (holdState !== null && holdState.until >= until) return;
    holdState = { kind, until };
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdState = null;
      publish();
      pump();
    }, ms);
    publish();
  }

  function halt() {
    isStopped = true;
    for (const row of rows) {
      if (!RUNNING.has(row.state)) continue;
      clearTimeout(row.timer);
      row.controller?.abort();
      // An upload cut off here may have arrived whole: it is looked up before "Try again" sends it.
      if (row.state === "uploading") row.unverified = true;
      Object.assign(row, { state: "stopped", controller: null, progress: null });
    }
    publish();
  }

  function stop(error: MediaUiError) {
    const first = !isStopped;
    halt();
    if (first) deps.onPageFailure(error);
  }

  function fail(row: Row, error: MediaUiError, giveUp = false) {
    set(row, { state: "failed", error, giveUp, controller: null, progress: null });
  }

  /** Classifies a refusal shared by the create and the upload; true when it handled it. */
  function common(row: Row, error: MediaUiError): boolean {
    if (STOPS.has(error.kind)) {
      stop(error);
      return true;
    }
    switch (error.kind) {
      case "busy":
        wait(row, "queued", secondsOr(error, BUSY_RETRY_MS), error);
        return true;
      case "intake-paused":
        set(row, { state: "waiting", error, progress: null, controller: null });
        holdQueue("intake-paused", secondsOr(error, PAUSED_RETRY_MS));
        void deps.readList();
        return true;
      case "rate-expensive":
        set(row, { state: "waiting", error, progress: null, controller: null });
        holdQueue("expensive", secondsOr(error, EXPENSIVE_HOLD_MS));
        return true;
      case "unavailable":
        // Still signed in: the file keeps its record and key and waits for the session, not for a tap on its row.
        sessionLost = true;
        set(row, { state: "waiting", error: null, progress: null, controller: null });
        return true;
      default:
        return false;
    }
  }

  function giveBack(mediaId: string) {
    givenBack.add(mediaId);
    deps.discard(mediaId);
  }

  /** The next wait after a state-unknown answer, or for the server (`queued`); false once the waits are used up. */
  function waitAgain(row: Row, state: "queued" | "retrying" = "retrying"): boolean {
    if (row.unknownAttempts >= UNKNOWN_BACKOFF_MS.length) return false;
    const ms = UNKNOWN_BACKOFF_MS[row.unknownAttempts];
    row.unknownAttempts += 1;
    wait(row, state, ms, state === "retrying" ? { kind: "state-unknown" } : null);
    return true;
  }

  /** What an answered list says of the row: `settled` when nothing is left to send, else its bytes are still awaited. */
  function settle(row: Row, list: MediaList): "settled" | "awaiting" {
    row.unverified = false;
    // Without a record there is nothing to look up: the create itself goes again with its key.
    if (row.mediaId === null) return "awaiting";
    const all = [...(list.items ?? []), ...(list.notAcceptedItems ?? []), ...(list.removedItems ?? [])];
    const item = all.find((entry) => entry.id === row.mediaId);
    const status = item?.status ?? "MISSING";
    if (item?.removed || status === "UPLOAD_EXPIRED" || status === "CANCELLED" || status === "MISSING") {
      fail(row, { kind: "upload-again" });
      return "settled";
    }
    if (status === "PROCESSING" || status === "READY" || status === "REJECTED" || status === "FAILED") {
      set(row, { state: "processing", error: null });
      return "settled";
    }
    return "awaiting";
  }

  /** Reads the list for the row; `unread` when no list was answered, `settled` also when the row is gone meanwhile. */
  async function lookUp(row: Row): Promise<"settled" | "awaiting" | "unread"> {
    set(row, { state: "checking", progress: null, controller: null });
    let list: MediaList | null = null;
    try {
      list = await deps.readList();
    } catch {
      list = null;
    }
    if (!alive(row, "checking")) return "settled";
    if (list !== null) return settle(row, list);
    row.unverified = row.mediaId !== null;
    return "unread";
  }

  /**
   * The file did not get through and `found` is what the list said: it goes again after the next wait. With the waits
   * used up, no list means no connection (`offline`), and a list answered for the first time means the connection has
   * just come back: another round. A file that fails while lists are answered ends in "Try again later".
   */
  function again(row: Row, found: "awaiting" | "unread") {
    const heardBefore = row.heard;
    if (found === "awaiting") row.heard = true;
    if (found === "awaiting" && spent(row)) {
      fail(row, { kind: "state-unknown" }, true);
      return;
    }
    if (waitAgain(row)) return;
    if (found === "unread") set(row, { state: "offline", error: null, heard: false });
    else if (heardBefore) fail(row, { kind: "state-unknown" }, true);
    // The run that called this ends now and takes the next waiting file, this one included.
    else set(row, { state: "waiting", error: null, unknownAttempts: 0 });
  }

  /** After a lost connection or an "in progress" answer: the list tells whether the bytes arrived. */
  async function recheck(row: Row) {
    const found = await lookUp(row);
    if (found !== "settled") again(row, found);
  }

  async function send(row: Row) {
    const hash = row.hash;
    const mediaId = row.mediaId;
    if (hash === null || mediaId === null) return;
    const controller = new AbortController();
    let sentBytes = 0;
    set(row, { state: "uploading", controller, progress: { sent: 0, total: row.sizeBytes } });
    const result = await deps.upload({
      mediaId,
      file: row.file,
      contentDigest: contentDigestHeader(hash.base64),
      signal: controller.signal,
      onProgress: (sent, total) => {
        sentBytes = sent;
        if (alive(row, "uploading")) set(row, { progress: { sent, total } });
      },
    });
    if (!alive(row, "uploading") || row.controller !== controller) return;
    if (result.ok) {
      set(row, { state: "processing", error: null, controller: null, progress: null });
      deps.onAnswer(result.data.setVersion);
      return;
    }
    const error = toMediaUiError(result, "upload") ?? { kind: "retry" as const };
    if (common(row, error)) return;
    switch (error.kind) {
      case "aborted":
        return;
      case "rate-bodies":
        wait(row, "queued", secondsOr(error, BODIES_RETRY_MS), error);
        return;
      case "state-unknown":
      case "in-progress":
      case "already-received":
        row.spentBytes += sentBytes;
        await recheck(row);
        return;
      default:
        fail(row, error);
    }
  }

  async function run(row: Row) {
    // A file above the server's own limit is never read whole into memory (a video picked by mistake would crash
    // the tab and its unsaved drafts): it fails here with the server's message.
    const max = deps.maxFileBytes();
    if (row.hash === null && max !== null && row.sizeBytes > max) {
      fail(row, { kind: "too-large" });
      return;
    }
    if (row.hash === null) {
      set(row, { state: "hashing", error: null });
      try {
        row.hash = await deps.hash(row.file);
      } catch {
        if (alive(row, "hashing")) fail(row, { kind: "retry" });
        return;
      }
      if (!alive(row, "hashing")) return;
    }
    if (row.mediaId === null) {
      set(row, { state: "creating", error: null });
      const result = await deps.create(deps.checklistId, {
        uploadKey: row.uploadKey,
        spaceId: row.placement.spaceId,
        category: row.placement.category,
        caption: row.placement.caption,
        sizeBytes: row.sizeBytes,
        contentSha256: row.hash.hex,
      });
      if (!alive(row, "creating")) {
        if (row.cancelled && result.ok && result.data.media?.id) giveBack(result.data.media.id);
        return;
      }
      if (!result.ok) {
        const error = toMediaUiError(result, "create") ?? { kind: "retry" as const };
        if (common(row, error)) return;
        if (error.kind === "duplicate" && row.replaces !== null && error.matchingMediaId === row.replaces) {
          // The duplicate is the row's own earlier record, still waiting for these bytes: send them to it.
          row.mediaId = row.replaces;
          row.replaces = null;
          await send(row);
          return;
        }
        // The duplicate is a photo the user cancelled: it is being removed, so the file waits for its place.
        const match = error.kind === "duplicate" ? (error.matchingMediaId ?? null) : null;
        if (match !== null && givenBack.has(match) && waitAgain(row, "queued")) return;
        if (error.kind === "limit-pending") wait(row, "queued", PENDING_RETRY_MS, error);
        // The answer was lost, not the create: the row keeps its key, which finds the record if there is one (SV-192).
        else if (error.kind !== "state-unknown") fail(row, error);
        else if (!waitAgain(row)) await recheck(row);
        return;
      }
      const media = result.data.media;
      row.mediaId = media?.id ?? null;
      row.unknownAttempts = 0;
      deps.onAnswer(result.data.setVersion);
      if (row.mediaId === null) {
        fail(row, { kind: "retry" });
        return;
      }
      // A replay of a record that ran out or was removed while the connection was gone: it takes no bytes any more.
      if (media?.removed || media?.status === "UPLOAD_EXPIRED" || media?.status === "CANCELLED") {
        fail(row, { kind: "upload-again" });
        return;
      }
      // A replay of a photo whose bytes the server already has: nothing to send.
      if (media?.status !== undefined && media.status !== "AWAITING_CONTENT") {
        set(row, { state: "processing", error: null });
        return;
      }
    } else if (row.unverified) {
      // The bytes may be there already: up to 20 MB are not sent again on a guess (spec 6.2).
      const found = await lookUp(row);
      if (found === "unread") again(row, found);
      if (found !== "awaiting") return;
    }
    await send(row);
  }

  function pump() {
    if (disposed || isStopped || sessionLost || holdState !== null) return;
    for (const row of rows) {
      if (inFlight >= MAX_PARALLEL_UPLOADS) break;
      if (row.state !== "waiting") continue;
      inFlight += 1;
      void run(row).finally(() => {
        inFlight -= 1;
        pump();
      });
    }
  }

  function newRow(file: Blob, placement: UploadPlacement): Row {
    nextId += 1;
    return {
      id: `upload-${nextId}`,
      placement,
      sizeBytes: file.size,
      uploadKey: deps.newUploadKey(),
      mediaId: null,
      state: "waiting",
      progress: null,
      error: null,
      giveUp: false,
      file,
      hash: null,
      controller: null,
      timer: undefined,
      unknownAttempts: 0,
      unverified: false,
      heard: false,
      spentBytes: 0,
      cancelled: false,
      replaces: null,
    };
  }

  /** Whether the bytes went out as often as they may without the user asking. */
  function spent(row: Row): boolean {
    return row.spentBytes >= Math.max(1, row.sizeBytes) * MAX_RESENT_TIMES;
  }

  /** Sends the rows `chosen` picks now, their waits reset; nothing in a stopped queue, nor bytes sent often enough. */
  function goOn(chosen: (row: Row) => boolean) {
    if (disposed || isStopped) return;
    const woken = rows.filter(chosen);
    if (woken.length === 0) return;
    for (const row of woken) {
      clearTimeout(row.timer);
      if (spent(row)) Object.assign(row, { state: "failed", error: { kind: "state-unknown" }, giveUp: true });
      else Object.assign(row, { state: "waiting", error: null, giveUp: false, unknownAttempts: 0, heard: false });
    }
    publish();
    pump();
  }

  const drop = (row: Row) => {
    clearTimeout(row.timer);
    row.controller?.abort();
    rows = rows.filter((entry) => entry !== row);
  };

  return {
    /** Adds one row per file (a new photo each), placement, category and caption shared. */
    add(files: readonly Blob[], placement: UploadPlacement): void {
      if (disposed || files.length === 0) return;
      isStopped = false;
      // Without a session the first call says so again, and nothing is sent.
      sessionLost = false;
      rows = [...rows, ...files.map((file) => newRow(file, placement))];
      publish();
      pump();
    },
    rows: (): readonly UploadRow[] => snapshot,
    hold: (): QueueHold | null => holdState,
    stopped: (): boolean => isStopped,
    /** The session is back after an outage: the files that waited for it go on. */
    sessionReturned(): void {
      sessionLost = false;
      pump();
    },
    /** Whether a file is still on its way (the leave guard asks before leaving). */
    running: (): boolean => rows.some((row) => RUNNING.has(row.state)),
    /** "Upload again": the same file as a new photo (a new key); the old row goes. */
    againAsNew(rowId: string): void {
      const row = rows.find((entry) => entry.id === rowId);
      if (row === undefined || disposed) return;
      const index = rows.indexOf(row);
      drop(row);
      const next = newRow(row.file, row.placement);
      next.replaces = row.mediaId;
      rows.splice(index, 0, next);
      isStopped = false;
      publish();
      pump();
    },
    /**
     * Takes a row off the uploader: a running upload is aborted and its record is given back (`discard`); a photo
     * known to be on the server (`processing`) stays in the grid.
     */
    cancel(rowId: string): void {
      const row = rows.find((entry) => entry.id === rowId);
      if (row === undefined) return;
      row.cancelled = true;
      drop(row);
      if (row.mediaId !== null && row.state !== "processing") giveBack(row.mediaId);
      publish();
      pump();
    },
    /**
     * "Try again": the same photo (same record and bytes) is sent again, its waits reset; for a row whose record still
     * awaits content or that waits for the connection. A row without a record starts over with its own key.
     */
    retry(rowId: string): void {
      const row = rows.find((entry) => entry.id === rowId);
      if (row === undefined || disposed || !["failed", "stopped", "offline"].includes(row.state)) return;
      clearTimeout(row.timer);
      Object.assign(row, { state: "waiting", error: null, giveUp: false, unknownAttempts: 0, heard: false, spentBytes: 0, progress: null });
      isStopped = false;
      publish();
      pump();
    },
    /**
     * The API answered a list read, `list` being the one now on screen: the files that wait for the connection go on,
     * unless the list says theirs arrived or ran out; the ones between two waits keep them.
     */
    apiAnswered(list: MediaList): void {
      if (disposed || isStopped) return;
      goOn((row) => row.state === "offline" && settle(row, list) === "awaiting");
    },
    /** The browser says the connection is back: every file it held up goes on at once, one that gave up included. */
    online(): void {
      if (deps.now() - lastOnline < ONLINE_COOLDOWN_MS) return;
      lastOnline = deps.now();
      goOn((row) => row.state === "offline" || row.state === "retrying" || (row.state === "failed" && row.giveUp));
    },
    /** The page lost its access (a 403 or 404 of any call): every file stops until the user tries again. */
    halt(): void {
      if (!disposed) halt();
    },
    /** Aborts everything: the page left, the user changed or signed out. */
    dispose(): void {
      disposed = true;
      clearTimeout(holdTimer);
      for (const row of rows) {
        clearTimeout(row.timer);
        row.controller?.abort();
        if (RUNNING.has(row.state)) Object.assign(row, { state: "stopped", controller: null });
      }
      publish();
    },
  };
}

export type UploadQueue = ReturnType<typeof createUploadQueue>;
