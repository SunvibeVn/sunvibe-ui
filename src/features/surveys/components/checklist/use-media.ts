"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type ApiResult, signedInUserId } from "@/features/auth/client";
import { useSessionReturn } from "@/features/lead-shared/client";

import type { ChecklistUiError } from "../../lib/checklist-ui-error";
import { newClientId } from "../../lib/checklist/client-id";
import { heldDetailsLost, heldMediaIds, withoutHeldDetails } from "../../lib/checklist/media-held-details";
import { attachPageEvents, createObjectUrlStore, type ObjectUrlStore } from "../../lib/checklist/media-object-urls";
import { listDecision } from "../../lib/checklist/media-ordering";
import { mediaPanelModel, rowsToRetry } from "../../lib/checklist/media-panel-model";
import { createMediaPoller, type MediaPoller, type PollResult } from "../../lib/checklist/media-polling";
import {
  createUploadQueue,
  type QueueHold,
  RUNNING,
  type UploadPlacement,
  type UploadQueue,
  type UploadRow,
} from "../../lib/checklist/media-upload-queue";
import type { GoneScope } from "../../lib/checklist/page-state";

import { sha256OfBlob } from "../../lib/content-hash";
import { type MediaUiError, toMediaUiError } from "../../lib/media-ui-error";
import {
  createMedia,
  deselectMedia,
  holdMedia,
  knownVersionOf,
  listMedia,
  releaseMediaHold,
  removeMedia,
} from "../../services/media-api";
import { getMediaImage } from "../../services/media-image-client";
import { uploadMediaContent } from "../../services/media-upload-transport";
import type { MediaHoldReason, MediaItem, MediaList, MediaRemovalInput, MediaVariant } from "../../types";
import type { ChecklistController } from "./checklist-context";
import type { MediaCommandOutcome, MediaController } from "./media-context";

/** The photo refusals the checklist page answers itself (404 leaves, 403 and read-only reload), as its own kinds. */
const PAGE_KINDS: ReadonlySet<MediaUiError["kind"]> = new Set([
  "not-found",
  "forbidden",
  "read-only",
  "takeover-required",
  "surveyor-ineligible",
  "signed-out",
  "unavailable",
]);

function pageErrorOf(error: MediaUiError): ChecklistUiError | null {
  if (!PAGE_KINDS.has(error.kind)) return null;
  return { kind: error.kind as ChecklistUiError["kind"], ...(error.correlationId === undefined ? {} : { correlationId: error.correlationId }) };
}

const PENDING = new Set(["AWAITING_CONTENT", "RECEIVING", "PROCESSING"]);
const hasPending = (list: MediaList | null): boolean => (list?.items ?? []).some((item) => PENDING.has(item.status ?? ""));

/** How often the removal of a cancelled photo is sent. */
const MAX_REMOVAL_TIMES = 5;
/** The longest `Retry-After` the removals wait for on the spot, and how often in a row; then a later list read sends them. */
const MAX_REMOVAL_WAIT_SECONDS = 60;
const MAX_REMOVAL_WAITS = 5;

/** The server did not take the call, which says nothing about the call itself: it may be sent again. */
function notTaken(result: ApiResult<unknown>): boolean {
  if (result.ok) return false;
  if (result.kind === "http") return result.status === 429 || result.status >= 500;
  return result.kind === "network" || result.kind === "unavailable";
}

/** The list on screen is older than the checklist read (a save or takeover changed what it counts). */
function listBehind(list: MediaList, view: ChecklistController["view"]): boolean {
  const basis = list.basis;
  return (
    (view.media?.setVersion ?? -1) > (list.setVersion ?? -1) ||
    (view.groups?.identification?.version ?? -1) > (basis?.identificationVersion ?? -1) ||
    (view.groups?.condition?.version ?? -1) > (basis?.conditionVersion ?? -1) ||
    (view.version ?? -1) > (basis?.checklistVersion ?? -1)
  );
}

/**
 * The photos of the checklist page (survey-media spec 6.2): the list read in the browser and polled by its rules,
 * applied only when it is not older than the screen (asking for a checklist read when it is newer), the uploader
 * queue, and the removal. A 404 or 403 of the list goes to the page like the W16 checklist calls. `media` stays the same
 * object while only the progress in `rows` changes (SV-258).
 */
export function useMedia(page: ChecklistController): { media: MediaController; rows: readonly UploadRow[] } {
  const { checklistId, view, userId } = page;
  const [list, setList] = useState<MediaList | null>(null);
  const [loadError, setLoadError] = useState<MediaUiError | null>(null);
  const listRef = useRef<MediaList | null>(null);
  const queueRef = useRef<UploadQueue | null>(null);
  const viewRef = useRef(view);
  const pageRef = useRef(page);
  const pollerRef = useRef<MediaPoller | null>(null);
  const imagesRef = useRef<ObjectUrlStore | null>(null);
  const [imagesVersion, setImagesVersion] = useState(0);
  const [imageEpoch, setImageEpoch] = useState(0);
  const live = useRef(false);
  /** The last list read was refused (403): photos that wait on the old list are no reason to ask every few seconds. */
  const refusedRef = useRef(false);
  /** How often the held details went: a list read sent before that says nothing about what may show now. */
  const refusalsRef = useRef(0);
  /**
   * Removals of cancelled photos the server did not take: how often they were tried, and before when they are not sent.
   * They go again once a list read is answered.
   */
  const removalsRef = useRef(new Map<string, { times: number; notBefore: number }>());
  /** The removals that go now, one after the other: the server takes only a few commands of a person at a time. */
  const givingRef = useRef<{ waiting: { mediaId: string; times: number }[]; running: boolean }>({ waiting: [], running: false });

  useEffect(() => {
    viewRef.current = view;
    pageRef.current = page;
  });

  /** `gone`: a 404 of the list is about the checklist, one of a photo perhaps about that photo only. */
  const failPage = useCallback((error: MediaUiError, gone: GoneScope): boolean => {
    const pageError = pageErrorOf(error);
    if (pageError === null) return false;
    void pageRef.current.fail(pageError, gone);
    return true;
  }, []);

  /** `canHold` is gone: no caption, actor, reason or image of a held photo stays in memory (SM-FE-07). */
  const dropHeldDetails = useCallback(() => {
    refusalsRef.current += 1;
    const shown = listRef.current;
    // Without `canHold` the server sent none of it.
    if (shown?.canHold !== true) return;
    for (const mediaId of heldMediaIds(shown)) imagesRef.current?.revokeMedia(mediaId);
    imagesRef.current?.revokeOtherVisits();
    listRef.current = withoutHeldDetails(shown);
    setList(listRef.current);
  }, []);

  /**
   * Gives back the record of a photo the user cancelled. Without a connection, or while the server cannot take it, it
   * is remembered: the bytes may have arrived, and the photo must not turn up on the checklist after all. The photos that
   * wait for their turn go also when the page was left meanwhile, but never under another sign-in; closing the tab ends
   * them. An answer that names a time to wait says nothing about the photo and is no try.
   */
  const giveBack = useCallback((mediaId: string) => {
    const giving = givingRef.current;
    giving.waiting.push({ mediaId, times: (removalsRef.current.get(mediaId)?.times ?? 0) + 1 });
    removalsRef.current.delete(mediaId);
    if (giving.running) return;
    giving.running = true;
    void (async () => {
      let ended = false;
      let waits = 0;
      const keep = (id: string, times: number, notBefore = 0) => {
        if (live.current) removalsRef.current.set(id, { times, notBefore });
      };
      for (let next = giving.waiting.shift(); next !== undefined; next = giving.waiting.shift()) {
        const { mediaId: id, times } = next;
        const signedIn = signedInUserId();
        if (signedIn !== userId) {
          // Nobody for now: the session may come back. Another person: never.
          if (signedIn === null) keep(id, times - 1);
          continue;
        }
        const result = await removeMedia(id, { correction: null });
        const seconds = notTaken(result) && !result.ok && result.kind === "http" ? (result.retryAfterSeconds ?? 0) : 0;
        if (seconds > 0) {
          if (seconds <= MAX_REMOVAL_WAIT_SECONDS && waits < MAX_REMOVAL_WAITS) {
            waits += 1;
            await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
            giving.waiting.unshift(next);
          } else keep(id, times - 1, Date.now() + seconds * 1000);
          continue;
        }
        waits = 0;
        if (notTaken(result) && times < MAX_REMOVAL_TIMES) keep(id, times);
        else ended = true;
      }
      giving.running = false;
      if (ended && live.current) pollerRef.current?.readNow();
    })();
  }, [userId]);

  /** `current`: the list on screen, when this answer says it is current; never when an older answer was refused. */
  const readList = useCallback(async (): Promise<PollResult & { current?: MediaList }> => {
    let result: Awaited<ReturnType<typeof listMedia>>;
    let refusals: number;
    do {
      refusals = refusalsRef.current;
      result = await listMedia(checklistId, listRef.current === null ? null : knownVersionOf(listRef.current));
      if (!live.current) return { kind: "failed" };
    } while (result.ok && refusals !== refusalsRef.current);
    if (result.ok) {
      refusedRef.current = false;
      for (const [mediaId, { notBefore }] of [...removalsRef.current]) if (notBefore <= Date.now()) giveBack(mediaId);
      if (result.data === null) {
        // 204: unchanged, and the viewer still sees the lead (reads may start again after a 403 or pagehide).
        imagesRef.current?.confirmAccess();
        if (listRef.current === null) return { kind: "unchanged" };
        queueRef.current?.apiAnswered(listRef.current);
        return { kind: "unchanged", current: listRef.current };
      }
      const decision = listDecision({ view: viewRef.current, list: listRef.current }, result.data);
      if (decision.apply) {
        // A read still on its way was sent before this answer: it must not bring the held details back (SV-074).
        if (heldDetailsLost(listRef.current, result.data)) {
          refusalsRef.current += 1;
          imagesRef.current?.revokeOtherVisits();
        }
        listRef.current = result.data;
        // Serving off, or a photo no longer servable: its object URLs go before the list shows (spec 6.2).
        imagesRef.current?.applyList(result.data);
        setList(result.data);
        setLoadError(null);
        // Told once the answer is on screen: the queue looks its files up in it (SV-195).
        queueRef.current?.apiAnswered(result.data);
      } else if (heldDetailsLost(listRef.current, result.data)) {
        // An older list, but `canHold` is a right of the viewer, not a version: the newest answer about it counts.
        dropHeldDetails();
      }
      if (decision.rereadChecklist) void pageRef.current.reload();
      return decision.apply ? { kind: "applied", current: result.data } : { kind: "unchanged" };
    }
    const error = toMediaUiError(result, "list") ?? { kind: "retry" as const };
    // A 429 keeps the list on screen and waits for its Retry-After (spec 6.2).
    if (result.kind === "http" && result.status === 429) return { kind: "rate-limited", retryAfterSeconds: error.retryAfterSeconds };
    if (error.kind === "not-found" || error.kind === "forbidden") {
      refusedRef.current = true;
      imagesRef.current?.revokeAll({ block: true });
    }
    if (failPage(error, "lead")) return { kind: "failed" };
    if (listRef.current === null) setLoadError(error);
    return { kind: "failed" };
  }, [checklistId, failPage, dropHeldDetails, giveBack]);

  const [rows, setRows] = useState<readonly UploadRow[]>([]);
  const [hold, setHold] = useState<QueueHold | null>(null);
  const [kept, setKept] = useState<readonly Blob[]>([]);

  // The uploader queue and the poller live while the panel is mounted; the poller reads at once, then by the rules
  // of spec 6.2. Leaving the page (or another user) stops every running upload; nothing is kept.
  useEffect(() => {
    live.current = true;
    const removals = removalsRef.current;
    const queue = createUploadQueue({
      checklistId,
      hash: (file) => sha256OfBlob(file),
      create: (id, input) => createMedia(id, input),
      upload: (input) => uploadMediaContent(input),
      readList: async () => (await readList()).current ?? null,
      onPageFailure: (error) => {
        failPage(error, "record");
      },
      onAnswer: () => pollerRef.current?.refresh(),
      discard: (mediaId) => {
        // Not a photo the list already shows with its bytes (a free removal of the holder's own photo, spec 4.7).
        const all = [...(listRef.current?.items ?? []), ...(listRef.current?.notAcceptedItems ?? [])];
        const status = all.find((item) => item.id === mediaId)?.status;
        if (status !== undefined && status !== "AWAITING_CONTENT" && status !== "RECEIVING") return;
        giveBack(mediaId);
      },
      maxFileBytes: () => listRef.current?.limits?.maxFileBytes ?? null,
      newUploadKey: () => newClientId(),
      now: () => Date.now(),
      onChange: () => {
        setRows(queue.rows());
        setHold(queue.hold());
      },
    });
    queueRef.current = queue;
    const images = createObjectUrlStore({
      read: (mediaId, variant, download, signal) => getMediaImage(mediaId, variant, { download, signal }),
      createObjectURL: (blob) => URL.createObjectURL(blob),
      revokeObjectURL: (url) => URL.revokeObjectURL(url),
      onPageFailure: (error) => {
        failPage(error, "record");
      },
      now: () => Date.now(),
      onChange: () => {
        setImagesVersion((version) => version + 1);
        setImageEpoch(images.epoch());
      },
      onServingOff: () => pollerRef.current?.readNow(),
    });
    imagesRef.current = images;
    const detachImages = attachPageEvents(window, document, images);
    const poller = createMediaPoller({
      read: async () => {
        const sentWith = viewRef.current;
        const result = await readList();
        // Refused as older than a checklist that came meanwhile: read again (SV-267). Without a list on screen the
        // effect below does not ask, and the photos would wait for the next poll.
        if (result.kind === "unchanged" && result.current === undefined && viewRef.current !== sentWith) pollerRef.current?.readNow();
        return result;
      },
      isPending: () => queue.running() || (!refusedRef.current && hasPending(listRef.current)),
      isVisible: () => document.visibilityState === "visible",
      now: () => Date.now(),
    });
    pollerRef.current = poller;
    poller.start();
    poller.readNow();
    const onVisibility = () => poller.onVisibilityChange();
    const onPageShow = (event: PageTransitionEvent) => poller.onPageShow(event.persisted);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    const onOnline = () => {
      queue.online();
      poller.readNow();
    };
    window.addEventListener("online", onOnline);
    return () => {
      live.current = false;
      poller.stop();
      pollerRef.current = null;
      queueRef.current = null;
      imagesRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
      detachImages();
      queue.dispose();
      // Next may keep this page hidden (Activity): no file, and no row of the queue that is gone, waits behind it.
      setRows([]);
      setHold(null);
      setKept([]);
      removals.clear();
      // Route leave, sign-out or user change (the scope remounts): every object URL is revoked.
      images.dispose();
    };
  }, [checklistId, readList, failPage, giveBack]);

  // A newer checklist read (a save, a takeover, a cascade) changes what the list counts: read it again.
  useEffect(() => {
    if (list !== null && listBehind(list, view)) pollerRef.current?.readNow();
  }, [list, view]);

  // A 403 or 404 of a checklist call (the lead was reassigned, the checklist is hidden): no image stays (SM-28).
  const { accessLost } = page;
  // Reads stay off until the next list read confirms access, so a 403 never loops (review M-1). No file is sent either.
  // What only `canHold` shows of a held photo goes too; that read says whether it comes back (SV-074 d).
  useEffect(() => {
    if (accessLost === 0) return;
    dropHeldDetails();
    imagesRef.current?.revokeAll({ block: true });
    queueRef.current?.halt();
  }, [accessLost, dropHeldDetails]);

  // A row that started or ended changes the poll rate; progress events do not (they would postpone the poll).
  const queueBusy = rows.some((row) => RUNNING.has(row.state));
  useEffect(() => {
    pollerRef.current?.refresh();
  }, [queueBusy]);

  const itemOf = useCallback(
    (mediaId: string): MediaItem | null =>
      [...(list?.items ?? []), ...(list?.notAcceptedItems ?? []), ...(list?.removedItems ?? [])].find((item) => item.id === mediaId) ??
      null,
    [list],
  );

  // Back after an outage of the session (SV-191): the list is read again and the waiting files go on.
  useSessionReturn(() => {
    pollerRef.current?.readNow();
    queueRef.current?.sessionReturned();
    imagesRef.current?.sessionReturned();
  });

  const remove = useCallback(
    async (mediaId: string, correction: MediaRemovalInput["correction"]): Promise<MediaCommandOutcome> => {
      const result = await removeMedia(mediaId, { correction });
      if (result.ok) {
        pollerRef.current?.readNow();
        return { kind: "done" };
      }
      const error = toMediaUiError(result, "remove") ?? { kind: "retry" as const };
      failPage(error, "record");
      if (error.kind === "stale") pollerRef.current?.readNow();
      return { kind: "failed", error };
    },
    [failPage],
  );

  const { reload: reloadChecklist } = page;
  const deselect = useCallback(
    async (mediaId: string, correction: MediaRemovalInput["correction"]): Promise<MediaCommandOutcome> => {
      const result = await deselectMedia(checklistId, mediaId, { correction });
      if (result.ok) {
        pollerRef.current?.readNow();
        return { kind: "done" };
      }
      const error = toMediaUiError(result, "remove") ?? { kind: "retry" as const };
      // A 404 may only say the photo is not carried into this revision: the reads say what is true, and a 404 on the
      // checklist itself leaves the page from there.
      if (error.kind === "not-found") {
        pollerRef.current?.readNow();
        await reloadChecklist();
        return { kind: "failed", error };
      }
      failPage(error, "record");
      if (error.kind === "stale") pollerRef.current?.readNow();
      return { kind: "failed", error };
    },
    [checklistId, failPage, reloadChecklist],
  );

  /** A hold or release answer: the list is read again; a refusal is the page's or the caller's (A-23). */
  const holdCommand = useCallback(
    async (send: () => ReturnType<typeof holdMedia>): Promise<MediaCommandOutcome> => {
      const result = await send();
      if (result.ok) {
        pollerRef.current?.readNow();
        return { kind: "done" };
      }
      const error = toMediaUiError(result, "hold") ?? { kind: "retry" as const };
      // A 403 on Hold or Release: the viewer no longer has `canHold`; the list read again says what stays.
      if (error.kind === "forbidden") {
        dropHeldDetails();
        pollerRef.current?.readNow();
      }
      failPage(error, "record");
      return { kind: "failed", error };
    },
    [failPage, dropHeldDetails],
  );

  const requestImage = useCallback(
    (mediaId: string, variant: MediaVariant, options?: { otherVisit?: boolean }) => imagesRef.current?.request(mediaId, variant, options),
    [],
  );
  const retainImage = useCallback((mediaId: string) => imagesRef.current?.retain(mediaId), []);
  const releaseImage = useCallback((mediaId: string) => imagesRef.current?.release(mediaId), []);
  const cancelDownload = useCallback((mediaId: string) => imagesRef.current?.cancelDownload(mediaId), []);

  const model = useMemo(() => (list === null ? null : mediaPanelModel(view, list, userId)), [list, view, userId]);

  // Only here, and another try may still bring it over, after a pause of the intake too: leaving would lose it.
  const unsent = (model?.canUpload === true || model?.intakePaused === true) && rowsToRetry(rows, itemOf).length > 0;

  const uploading = queueBusy || kept.length > 0 || unsent;

  const media = useMemo<MediaController>(() => ({
    list,
    model,
    loadError,
    hold,
    kept,
    uploading,
    addFiles: (files: readonly Blob[], placement: UploadPlacement) => queueRef.current?.add(files, placement),
    keepFiles: (files: readonly Blob[]) => setKept((before) => [...before, ...files]),
    dropKept: () => setKept([]),
    uploadAgain: (rowId: string) => queueRef.current?.againAsNew(rowId),
    tryAgain: (rowId: string) => queueRef.current?.retry(rowId),
    retryAll: () => {
      for (const { id, again } of rowsToRetry(queueRef.current?.rows() ?? [], itemOf)) {
        if (again === "same") queueRef.current?.retry(id);
        else queueRef.current?.againAsNew(id);
      }
    },
    cancelRow: (rowId: string) => queueRef.current?.cancel(rowId),
    itemOf,
    remove,
    deselect,
    reloadList: () => pollerRef.current?.readNow(),
    holdPhoto: (mediaId: string, reason: MediaHoldReason) => holdCommand(() => holdMedia(mediaId, reason)),
    releasePhoto: (mediaId: string) => holdCommand(() => releaseMediaHold(mediaId)),
    // `imagesVersion` changes with every image answer, so the parts that show images render again.
    image: (mediaId: string, variant: MediaVariant) => (imagesVersion >= 0 ? imagesRef.current?.get(mediaId, variant) : undefined),
    imageEpoch,
    requestImage,
    retainImage,
    releaseImage,
    download: (mediaId: string) =>
      imagesRef.current?.download(mediaId) ?? Promise.resolve({ ok: false as const, error: { kind: "aborted" as const } }),
    cancelDownload,
    releaseDownload: (url: string) => imagesRef.current?.releaseDownload(url),
  }), [
    list,
    model,
    loadError,
    hold,
    kept,
    uploading,
    itemOf,
    remove,
    deselect,
    holdCommand,
    imagesVersion,
    imageEpoch,
    requestImage,
    retainImage,
    releaseImage,
    cancelDownload,
  ]);
  return { media, rows };
}
