import type { PhotoImageResult, PhotoVariant } from "../services/photo-image-transport";

// The private images of one page (listing-publish E06-S13, spec section 6 "The states of the photo reads",
// E06S13-P13), in page memory only: at most four reads at once, one object URL per photo and variant, both counted over
// all lists of the page. A URL is made only for a photo that is still shown, and it is revoked when no list shows the
// photo any more, when the page goes and when the session ends.

/** `waiting`: refused for now and read again by itself; `budget`: the hour's reads of this variant are used up. */
export type PhotoImageState =
  | { kind: "loading" }
  | { kind: "waiting" }
  | { kind: "ready"; url: string }
  | { kind: "budget" }
  | { kind: "unshowable" }
  | { kind: "unavailable" };

export type PhotoImagesDeps = {
  read(listingId: string, photoId: string, variant: PhotoVariant, signal: AbortSignal): Promise<PhotoImageResult>;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  /** Calls `then` after `ms`; answers what cancels it. */
  wait(ms: number, then: () => void): () => void;
};

/** One list of photos on the page. */
export interface PhotoImagesHolder {
  /** The READY photos of this list: an image of a photo that no list shows any more is revoked. */
  show(listingId: string, photoIds: readonly string[]): void;
  /**
   * Asks for an image of a photo shown here, once however often it is called. One that the budget refused is asked for
   * again, but for a thumbnail, which a page asks for by itself.
   */
  request(photoId: string, variant: PhotoVariant): void;
  /** Null before the image is asked for, and after it is revoked. */
  get(photoId: string, variant: PhotoVariant): PhotoImageState | null;
  close(): void;
}

export interface PhotoImages {
  /** `onChange` is called after each change of an image, of any list, and after each `show` of this one. */
  open(onChange: () => void): PhotoImagesHolder;
}

const MAX_READS = 4;
/** How often one image is read in all. */
const MAX_TRIES = 3;
/** The wait before the next try when the answer names none. */
const DEFAULT_WAIT_SECONDS = 5;

const LOADING: PhotoImageState = { kind: "loading" };
const NOTHING_TO_STOP = () => undefined;

type Failure = Exclude<PhotoImageResult, { ok: true }>;

/** What a failed read comes to; `retry`: tried again after the wait, and `last` when it was the last try. */
type FailureOutcome =
  | { kind: "ended"; state: PhotoImageState }
  | { kind: "retry"; seconds: number; last: PhotoImageState }
  | { kind: "budget" }
  | { kind: "signed-out" };

const UNSHOWABLE: FailureOutcome = { kind: "ended", state: { kind: "unshowable" } };

function outcomeOf(failure: Failure): FailureOutcome {
  switch (failure.kind) {
    case "signed-out":
      return { kind: "signed-out" };
    case "network":
    case "unavailable":
      return { kind: "retry", seconds: DEFAULT_WAIT_SECONDS, last: { kind: "unshowable" } };
    case "not-jpeg":
      return UNSHOWABLE;
    case "http": {
      const { status, code, fieldErrors, retryAfterSeconds } = failure;
      const names = (field: string) => fieldErrors.some((entry) => entry.field === field);
      if (status === 429 && names("budget")) return { kind: "budget" };
      if (status === 503 && code === "MEDIA_SERVING_DISABLED") return { kind: "ended", state: { kind: "unavailable" } };
      const busy = status === 503 && (code === "MEDIA_SERVER_BUSY" || code === "MEDIA_STORE_UNAVAILABLE");
      if (busy || (status === 429 && names("concurrency"))) {
        return { kind: "retry", seconds: retryAfterSeconds ?? DEFAULT_WAIT_SECONDS, last: { kind: "unavailable" } };
      }
      return UNSHOWABLE;
    }
  }
}

/** One image that a list shows: a photo that leaves and comes back gets another entry, so a late answer finds none. */
type Entry = {
  key: string;
  listingId: string;
  photoId: string;
  variant: PhotoVariant;
  state: PhotoImageState;
  tries: number;
  /** Aborts the read or cancels the wait that runs for it. */
  stop: () => void;
};

type Shown = { listingId: string; photoIds: ReadonlySet<string>; onChange: () => void };

const keyOf = (listingId: string, photoId: string, variant: PhotoVariant) => `${listingId} ${photoId} ${variant}`;

export function createPhotoImages(deps: PhotoImagesDeps): PhotoImages {
  const lists = new Set<Shown>();
  const entries = new Map<string, Entry>();
  /** The images that wait for a place, in the order they were asked for. */
  let queue: Entry[] = [];
  /** The reads on their way, the aborted ones included until they end: the server counts them too. */
  let reading = 0;
  /** A read found the session ended: nothing is asked until the last list closed. */
  let signedOut = false;

  function changed(): void {
    for (const list of [...lists]) list.onChange();
  }

  function revoke(entry: Entry): void {
    entries.delete(entry.key);
    queue = queue.filter((other) => other !== entry);
    entry.stop();
    if (entry.state.kind === "ready") deps.revokeUrl(entry.state.url);
  }

  /** Revokes the images of the photos that no list shows any more. */
  function dropUnshown(): void {
    const gone = [...entries.values()].filter(
      ({ listingId, photoId }) => ![...lists].some((list) => list.listingId === listingId && list.photoIds.has(photoId)),
    );
    for (const entry of gone) revoke(entry);
    if (gone.length > 0) changed();
  }

  function enqueue(entry: Entry): void {
    entry.state = LOADING;
    queue.push(entry);
    changed();
    startReads();
  }

  function startReads(): void {
    while (reading < MAX_READS) {
      const next = queue.shift();
      if (next === undefined) return;
      void read(next);
    }
  }

  async function read(entry: Entry): Promise<void> {
    const controller = new AbortController();
    entry.stop = () => controller.abort();
    entry.tries += 1;
    reading += 1;
    let result: PhotoImageResult;
    try {
      result = await deps.read(entry.listingId, entry.photoId, entry.variant, controller.signal);
    } catch {
      result = { ok: false, kind: "network" };
    }
    reading -= 1;
    // Revoked meanwhile, and perhaps asked for anew: the late answer counts for nothing, and no URL is made of it.
    if (entries.get(entry.key) === entry) {
      entry.stop = NOTHING_TO_STOP;
      settle(entry, result);
    }
    startReads();
  }

  function settle(entry: Entry, result: PhotoImageResult): void {
    if (result.ok) {
      entry.state = { kind: "ready", url: deps.createUrl(result.data) };
      changed();
      return;
    }
    const outcome = outcomeOf(result);
    switch (outcome.kind) {
      case "ended":
        entry.state = outcome.state;
        break;
      case "retry":
        if (entry.tries >= MAX_TRIES) {
          entry.state = outcome.last;
          break;
        }
        entry.state = { kind: "waiting" };
        entry.stop = deps.wait(outcome.seconds * 1_000, () => {
          entry.stop = NOTHING_TO_STOP;
          enqueue(entry);
        });
        break;
      case "budget":
        endBudget(entry);
        break;
      case "signed-out":
        signedOut = true;
        for (const other of [...entries.values()]) revoke(other);
        break;
    }
    changed();
  }

  /** The hour's reads of a variant are used up: the images of it that are queued or wait are not asked for either. */
  function endBudget(refused: Entry): void {
    for (const entry of entries.values()) {
      if (entry.variant !== refused.variant) continue;
      if (entry !== refused && entry.state.kind !== "waiting" && !queue.includes(entry)) continue;
      entry.stop();
      entry.stop = NOTHING_TO_STOP;
      entry.state = { kind: "budget" };
    }
    queue = queue.filter(({ variant }) => variant !== refused.variant);
  }

  const budgetUsed = (variant: PhotoVariant) => [...entries.values()].some((entry) => entry.variant === variant && entry.state.kind === "budget");

  function request(listingId: string, photoId: string, variant: PhotoVariant): void {
    const key = keyOf(listingId, photoId, variant);
    const known = entries.get(key);
    // A person asks for a preview; a thumbnail is asked for by the page itself.
    const again = known?.state.kind === "budget" && variant !== "thumbnail";
    if (known !== undefined && !again) return;
    const entry: Entry = { key, listingId, photoId, variant, state: LOADING, tries: 0, stop: NOTHING_TO_STOP };
    const refused = variant === "thumbnail" && budgetUsed(variant);
    entries.set(key, entry);
    if (refused) {
      entry.state = { kind: "budget" };
      changed();
    } else {
      enqueue(entry);
    }
  }

  return {
    open(onChange) {
      const list: Shown = { listingId: "", photoIds: new Set(), onChange };
      lists.add(list);
      const shows = (photoId: string) => lists.has(list) && list.photoIds.has(photoId);
      return {
        show(listingId, photoIds) {
          list.listingId = listingId;
          list.photoIds = new Set(photoIds);
          dropUnshown();
          // Another list may have loaded them already, and then no read follows that would tell this one.
          onChange();
        },
        request(photoId, variant) {
          if (!signedOut && shows(photoId)) request(list.listingId, photoId, variant);
        },
        get: (photoId, variant) => (shows(photoId) ? (entries.get(keyOf(list.listingId, photoId, variant))?.state ?? null) : null),
        close() {
          lists.delete(list);
          dropUnshown();
          if (lists.size === 0) signedOut = false;
        },
      };
    },
  };
}
