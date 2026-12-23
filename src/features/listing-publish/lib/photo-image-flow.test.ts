import { describe, expect, it, vi } from "vitest";

import type { PhotoImageResult, PhotoVariant } from "../services/photo-image-transport";

import { createPhotoImages, type PhotoImagesHolder } from "./photo-image-flow";

const LISTING = "L1";
const JPEG: PhotoImageResult = { ok: true, status: 200, replayed: false, data: new Blob(["x"], { type: "image/jpeg" }) };
const http = (status: number, code: string, patch: { field?: string; retryAfterSeconds?: number } = {}): PhotoImageResult => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: patch.field === undefined ? [] : [{ field: patch.field, message: "Fixed server message." }],
  ...(patch.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: patch.retryAfterSeconds }),
});
const NETWORK: PhotoImageResult = { ok: false, kind: "network" };
const BUDGET = http(429, "RATE_LIMITED", { field: "budget", retryAfterSeconds: 1_800 });
const CROWDED = http(429, "RATE_LIMITED", { field: "concurrency", retryAfterSeconds: 2 });
const STORE_AWAY = http(503, "MEDIA_STORE_UNAVAILABLE", { retryAfterSeconds: 10 });

/** The images over reads and waits that the test ends by hand. */
function setup() {
  const reads: { of: string; signal: AbortSignal; resolve: (result: PhotoImageResult) => void; reject: (reason: Error) => void }[] = [];
  const waits: { ms: number; cancelled: boolean; then: () => void }[] = [];
  const created: string[] = [];
  const revoked: string[] = [];
  const images = createPhotoImages({
    read: (listingId, photoId, variant, signal) =>
      new Promise((resolve, reject) => reads.push({ of: `${listingId} ${photoId} ${variant}`, signal, resolve, reject })),
    createUrl: () => {
      created.push(`blob:${created.length + 1}`);
      return created[created.length - 1];
    },
    revokeUrl: (url) => void revoked.push(url),
    wait: (ms, then) => {
      const wait = { ms, cancelled: false, then };
      waits.push(wait);
      return () => {
        wait.cancelled = true;
      };
    },
  });
  /** Everything that follows from an answer has happened. */
  const settled = () => new Promise<void>((done) => setTimeout(done, 0));
  return {
    images,
    waits,
    reads,
    revoked,
    asked: () => reads.map(({ of }) => of.replace(`${LISTING} `, "")),
    /** The URLs that are not revoked. */
    alive: () => created.filter((url) => !revoked.includes(url)),
    answer: async (index: number, result: PhotoImageResult) => {
      reads[index].resolve(result);
      await settled();
    },
    breakOff: async (index: number) => {
      reads[index].reject(new Error("no answer"));
      await settled();
    },
    endWait: async (index: number) => {
      if (!waits[index].cancelled) waits[index].then();
      await settled();
    },
  };
}

/** A list of the page that shows these photos and asks for their thumbnails, as a section does. */
function open(images: ReturnType<typeof setup>["images"], photoIds: readonly string[], onChange: () => void = () => undefined): PhotoImagesHolder {
  const holder = images.open(onChange);
  holder.show(LISTING, photoIds);
  for (const photoId of photoIds) holder.request(photoId, "thumbnail");
  return holder;
}
const kinds = (holder: PhotoImagesHolder, photoIds: readonly string[], variant: PhotoVariant = "thumbnail") =>
  photoIds.map((photoId) => holder.get(photoId, variant)?.kind ?? null);

describe("the photo images of a page (listing-publish E06-S13, spec section 6, E06S13-P13, S13-AC-8, AC-19)", () => {
  it("photoImages_five_fourAtOnce: four reads run at once and the fifth starts when one of them ended; asking twice reads once", async () => {
    const { images, asked, answer } = setup();
    const all = ["A", "B", "C", "D", "E"];
    const holder = open(images, all);
    for (const photoId of all) holder.request(photoId, "thumbnail");
    expect(asked()).toEqual(["A thumbnail", "B thumbnail", "C thumbnail", "D thumbnail"]);
    expect(kinds(holder, all)).toEqual(["loading", "loading", "loading", "loading", "loading"]);

    await answer(2, JPEG);
    expect(asked().slice(4)).toEqual(["E thumbnail"]);
    expect(holder.get("C", "thumbnail")).toEqual({ kind: "ready", url: "blob:1" });
    // Only a photo of the list is asked for.
    holder.request("Z", "thumbnail");
    expect([holder.get("Z", "thumbnail"), asked().length]).toEqual([null, 5]);
  });

  it("photoImages_twoHolders_shareTheFourPlacesAndOneUrl: two sections of a page share the four places, and a photo both show is read once and has one URL, which lives until neither shows it", async () => {
    const { images, asked, answer, alive } = setup();
    const changes = [vi.fn(), vi.fn()];
    const first = open(images, ["A", "B", "C"], changes[0]);
    const second = open(images, ["A", "D", "E"], changes[1]);
    expect(asked()).toEqual(["A thumbnail", "B thumbnail", "C thumbnail", "D thumbnail"]);

    for (const change of changes) change.mockClear();
    await answer(0, JPEG);
    expect(changes.map((change) => change.mock.calls.length > 0)).toEqual([true, true]);
    expect([first.get("A", "thumbnail"), second.get("A", "thumbnail")]).toEqual([
      { kind: "ready", url: "blob:1" },
      { kind: "ready", url: "blob:1" },
    ]);

    first.close();
    expect(alive()).toEqual(["blob:1"]);
    second.close();
    expect(alive()).toEqual([]);
  });

  it("photoImages_showPhotoAlreadyLoaded_listToldNothingRead: a list that comes to show a photo another list loaded is told so, since no read follows that would tell it", async () => {
    const { images, asked, answer } = setup();
    open(images, ["A", "B"]);
    await answer(0, JPEG);
    await answer(1, JPEG);
    const told = vi.fn();
    const later = open(images, ["A"], told);
    expect([told.mock.calls.length > 0, later.get("A", "thumbnail")]).toEqual([true, { kind: "ready", url: "blob:1" }]);

    told.mockClear();
    later.show(LISTING, ["A", "B"]);
    expect([told.mock.calls.length > 0, later.get("B", "thumbnail"), asked().length]).toEqual([true, { kind: "ready", url: "blob:2" }, 2]);
  });

  it("photoImages_waitingImage_holdsNoPlace: an image that waits gives its place to the next one", async () => {
    const { images, asked, answer, waits } = setup();
    const all = ["A", "B", "C", "D", "E", "F"];
    const holder = open(images, all);
    await answer(0, CROWDED);
    await answer(1, STORE_AWAY);
    expect(waits.map(({ ms }) => ms)).toEqual([2_000, 10_000]);
    expect(asked()).toEqual(all.map((photoId) => `${photoId} thumbnail`));
    expect(kinds(holder, all)).toEqual(["waiting", "waiting", "loading", "loading", "loading", "loading"]);
  });

  it("photoImages_retryAfter_thenPicture: a refusal for now is read again after its Retry-After, after 5 seconds without one, and the picture then shows; nothing is asked before", async () => {
    const { images, asked, answer, waits, endWait } = setup();
    const holder = open(images, ["A"]);
    await answer(0, http(503, "MEDIA_SERVER_BUSY", { retryAfterSeconds: 10 }));
    expect([asked().length, waits[0].ms, holder.get("A", "thumbnail")]).toEqual([1, 10_000, { kind: "waiting" }]);
    await endWait(0);
    expect([asked().length, holder.get("A", "thumbnail")]).toEqual([2, { kind: "loading" }]);
    await answer(1, http(429, "RATE_LIMITED", { field: "concurrency" }));
    expect(waits[1].ms).toBe(5_000);
    await endWait(1);
    await answer(2, JPEG);
    expect(holder.get("A", "thumbnail")).toEqual({ kind: "ready", url: "blob:1" });
  });

  it("photoImages_threeTriesStoreAway_unavailable: after the third refusal for now the photos are temporarily unavailable, and nothing more is asked", async () => {
    for (const refusal of [STORE_AWAY, CROWDED, http(503, "MEDIA_SERVER_BUSY", { retryAfterSeconds: 10 })]) {
      const { images, asked, answer, waits, endWait } = setup();
      const holder = open(images, ["A"]);
      await answer(0, refusal);
      await endWait(0);
      await answer(1, refusal);
      await endWait(1);
      await answer(2, refusal);
      holder.request("A", "thumbnail");
      expect([holder.get("A", "thumbnail"), waits.length, asked().length]).toEqual([{ kind: "unavailable" }, 2, 3]);
    }
  });

  it("photoImages_threeTriesNoAnswer_unshowable: a read without an answer, a lost connection or the session away, is tried again after 5 seconds; after the third the photo cannot be shown", async () => {
    const { images, asked, answer, breakOff, waits, endWait } = setup();
    const holder = open(images, ["A"]);
    await answer(0, NETWORK);
    expect(holder.get("A", "thumbnail")).toEqual({ kind: "waiting" });
    await endWait(0);
    await answer(1, { ok: false, kind: "unavailable", retryAfterSeconds: 60 });
    await endWait(1);
    await breakOff(2);
    expect([holder.get("A", "thumbnail"), waits.map(({ ms }) => ms), asked().length]).toEqual([{ kind: "unshowable" }, [5_000, 5_000], 3]);
  });

  it("photoImages_notAvailableNotFoundOrNotJpeg_unshowableNoRetry: a 409, a 404, an answer that is no JPEG and any other refusal end at once", async () => {
    const answers: PhotoImageResult[] = [
      http(409, "MEDIA_NOT_AVAILABLE"),
      http(404, "NOT_FOUND"),
      { ok: false, kind: "not-jpeg" },
      http(403, "ACCESS_DENIED"),
      http(500, "INTERNAL_ERROR"),
      http(503, "ANOTHER_CODE", { retryAfterSeconds: 1 }),
      http(429, "RATE_LIMITED", { field: "anotherField", retryAfterSeconds: 1 }),
    ];
    for (const refusal of answers) {
      const { images, asked, answer, waits } = setup();
      const holder = open(images, ["A"]);
      await answer(0, refusal);
      holder.request("A", "thumbnail");
      expect([holder.get("A", "thumbnail"), waits.length, asked().length]).toEqual([{ kind: "unshowable" }, 0, 1]);
    }
  });

  it("photoImages_servingDisabled_unavailableNoRetry: with serving off the photos are temporarily unavailable, and the Retry-After is not followed", async () => {
    const { images, asked, answer, waits } = setup();
    const holder = open(images, ["A"]);
    await answer(0, http(503, "MEDIA_SERVING_DISABLED", { retryAfterSeconds: 60 }));
    holder.request("A", "thumbnail");
    expect([holder.get("A", "thumbnail"), waits.length, asked().length]).toEqual([{ kind: "unavailable" }, 0, 1]);
  });

  it("photoImages_budget_onceNotAskedAgain: once the hour's budget refuses a thumbnail, neither the queued, the waiting nor a new one is asked; the other variants go on, and a pressed preview is asked again each time", async () => {
    const { images, asked, answer, waits } = setup();
    const all = ["A", "B", "C", "D", "E", "F"];
    const holder = open(images, all);
    // D waits and E takes its place; F is still in the queue when the budget is used up.
    await answer(3, CROWDED);
    holder.request("A", "preview");
    await answer(0, BUDGET);
    expect(kinds(holder, all)).toEqual(["budget", "loading", "loading", "budget", "loading", "budget"]);
    expect([waits[0].cancelled, waits.length]).toEqual([true, 1]);
    expect(asked().slice(4)).toEqual(["E thumbnail", "A preview"]);

    // What is on its way may still arrive; the list read again asks for no thumbnail, not for a new photo either.
    await answer(1, JPEG);
    holder.show(LISTING, [...all, "G"]);
    for (const photoId of [...all, "G"]) holder.request(photoId, "thumbnail");
    expect(kinds(holder, ["B", "F", "G"])).toEqual(["ready", "budget", "budget"]);
    expect(asked()).toHaveLength(6);

    await answer(5, BUDGET);
    expect(holder.get("A", "preview")).toEqual({ kind: "budget" });
    holder.request("A", "preview");
    expect([asked().slice(6), holder.get("A", "preview")]).toEqual([["A preview"], { kind: "loading" }]);
    await answer(6, JPEG);
    expect(holder.get("A", "preview")?.kind).toBe("ready");
  });

  it("photoImages_photoGoneOrClosed_urlsRevokedReadsAborted: a photo that leaves the list loses its URL, its read and its wait at once, the others keep theirs; closing the list ends all of them", async () => {
    const { images, reads, asked, answer, waits, alive } = setup();
    const holder = open(images, ["A", "B", "C", "D", "E", "F"]);
    await answer(0, JPEG);
    await answer(1, CROWDED);
    await answer(2, JPEG);
    expect(asked()).toHaveLength(6);
    // A is ready, B waits, D is being read: the three go. C, E and F stay.
    holder.show(LISTING, ["C", "E", "F"]);
    expect(kinds(holder, ["A", "B", "C", "D", "E", "F"])).toEqual([null, null, "ready", null, "loading", "loading"]);
    expect([alive(), waits[0].cancelled, reads.map(({ signal }) => signal.aborted)]).toEqual([
      ["blob:2"],
      true,
      [false, false, false, true, false, false],
    ]);

    holder.close();
    expect(alive()).toEqual([]);
    expect(reads.slice(4).map(({ signal }) => signal.aborted)).toEqual([true, true]);
    holder.request("C", "thumbnail");
    expect([holder.get("C", "thumbnail"), asked().length]).toEqual([null, 6]);
  });

  it("photoImages_answerAfterRevoke_urlRevokedAtOnce: a picture that arrives after its photo left makes no URL that stays, also when the photo is back and is read anew", async () => {
    const { images, answer, alive, asked } = setup();
    const changed = vi.fn();
    const holder = open(images, ["A"], changed);
    holder.show(LISTING, []);
    holder.show(LISTING, ["A"]);
    holder.request("A", "thumbnail");
    changed.mockClear();
    await answer(0, JPEG);
    expect([alive(), holder.get("A", "thumbnail"), changed.mock.calls.length]).toEqual([[], { kind: "loading" }, 0]);
    // The late refusal of the old read says nothing about the new one either.
    expect(asked()).toEqual(["A thumbnail", "A thumbnail"]);
    await answer(1, JPEG);
    expect([alive().length, holder.get("A", "thumbnail")?.kind]).toEqual([1, "ready"]);

    holder.close();
    expect(alive()).toEqual([]);
  });

  it("photoImages_signedOut_allRevoked: a read that finds the session ended drops every image, stops the others and asks nothing more, until the page is opened anew", async () => {
    const { images, reads, answer, alive, asked } = setup();
    const holder = open(images, ["A", "B", "C", "D", "E", "F"]);
    await answer(0, JPEG);
    await answer(1, { ok: false, kind: "signed-out" });
    expect(kinds(holder, ["A", "B", "C", "D", "E", "F"])).toEqual([null, null, null, null, null, null]);
    expect([alive(), reads.slice(2).every(({ signal }) => signal.aborted), asked().length]).toEqual([[], true, 5]);
    holder.request("A", "thumbnail");
    expect([asked().length, holder.get("A", "thumbnail")]).toEqual([5, null]);

    holder.close();
    for (const index of [2, 3, 4]) await answer(index, NETWORK);
    open(images, ["A"]);
    expect(asked().slice(5)).toEqual(["A thumbnail"]);
  });
});
