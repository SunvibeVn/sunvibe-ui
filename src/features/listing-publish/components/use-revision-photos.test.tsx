import { act, render, renderHook, screen } from "@testing-library/react";
import { Activity } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { PhotoListRead } from "../lib/photo-model";
import type { ListingPhotoItem, ListingRevisionPhotos } from "../types";

// The edge only: the photo list, so no request leaves the test.
vi.mock("../services/photo-api", () => ({ getListingRevisionPhotos: vi.fn() }));

import { getListingRevisionPhotos } from "../services/photo-api";

import { useRevisionPhotos } from "./use-revision-photos";

type Answer = ApiResult<ListingRevisionPhotos>;

const PHOTO: ListingPhotoItem = {
  photoId: "P1",
  status: "READY",
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: null,
  capturedOn: "2026-12-21",
  photographerId: "S1",
  photographerName: null,
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: null,
  sizeBytes: 4,
  cover: false,
};
const listOf = (...photoIds: string[]): Answer => ({
  ok: true,
  status: 200,
  replayed: false,
  data: {
    revisionNo: 2,
    photos: photoIds.map((photoId) => ({ ...PHOTO, photoId })),
    consent: { interior: true, exterior: true, advertisingAllowed: true },
    limit: 20,
    mayUpload: false,
    intakePaused: false,
    servingEnabled: true,
  },
});
const FAILED: Answer = { ok: false, kind: "http", status: 500, code: "INTERNAL_ERROR", fieldErrors: [] };

/** Answers held until the test lets them go, in the order of the reads. */
function heldAnswers() {
  const settle: ((answer: Answer) => void)[] = [];
  vi.mocked(getListingRevisionPhotos).mockImplementation(() => new Promise((resolve) => settle.push(resolve)));
  return (read: number, answer: Answer) => act(async () => settle[read]?.(answer));
}

/** What the hook says, in short: the ids of the photos or the kind of the model, "loading" before one. */
function said({ model, outdated, retry }: PhotoListRead) {
  let shown: string = model?.kind ?? "loading";
  if (model?.kind === "ready") shown = model.tiles.map((tile) => tile.photoId).join(" ");
  return [shown, outdated ? "outdated" : "current", retry];
}

function readPhotos(revisionNo: number | null) {
  const { result, rerender } = renderHook(
    (props: { revisionNo: number | null; refresh: number }) => useRevisionPhotos("L1", props.revisionNo, props.refresh),
    { initialProps: { revisionNo, refresh: 0 } },
  );
  return { now: () => said(result.current), retry: () => act(() => result.current.onRetry()), rerender };
}
const reads = () => vi.mocked(getListingRevisionPhotos).mock.calls;

describe("useRevisionPhotos (listing-publish E06-S13, spec section 6, E06S13-P14, P20)", () => {
  beforeEach(() => {
    vi.mocked(getListingRevisionPhotos).mockReset();
  });

  it("useRevisionPhotos_retry_readsTheListAlone: a failed first read is an error that stays while 'Try again' reads the list, says that it runs and that it failed once more, and goes with the list that answers", async () => {
    const answer = heldAnswers();
    const { now, retry } = readPhotos(2);
    expect(now()).toEqual(["loading", "current", "none"]);
    await answer(0, FAILED);
    expect(now()).toEqual(["error", "current", "none"]);
    retry();
    expect([now(), reads()]).toEqual([["error", "current", "running"], [["L1", 2], ["L1", 2]]]);
    await answer(1, FAILED);
    expect(now()).toEqual(["error", "current", "failedAgain"]);
    retry();
    expect(now()).toEqual(["error", "current", "running"]);
    await answer(2, listOf("P1"));
    expect([now(), reads().length]).toEqual([["P1", "current", "none"], 3]);
  });

  it("useRevisionPhotos_laterReadFails_listStaysOutdated: a read again that fails keeps the list and says that it may be out of date, until a read works", async () => {
    const answer = heldAnswers();
    const { now, retry, rerender } = readPhotos(2);
    await answer(0, listOf("P1", "P2"));
    rerender({ revisionNo: 2, refresh: 1 });
    expect(now()).toEqual(["P1 P2", "current", "none"]);
    await answer(1, FAILED);
    expect(now()).toEqual(["P1 P2", "outdated", "none"]);
    retry();
    await answer(2, FAILED);
    expect(now()).toEqual(["P1 P2", "outdated", "failedAgain"]);
    rerender({ revisionNo: 2, refresh: 2 });
    await answer(3, listOf("P2"));
    expect(now()).toEqual(["P2", "current", "none"]);
  });

  it("useRevisionPhotos_noRevision_noRead: with no revision nothing is read or shown; the list of a revision goes when there is none any more", async () => {
    const answer = heldAnswers();
    const { now, rerender } = readPhotos(null);
    await act(async () => undefined);
    expect([now(), reads()]).toEqual([["loading", "current", "none"], []]);
    rerender({ revisionNo: 1, refresh: 0 });
    await answer(0, listOf("P1"));
    expect([now(), reads()]).toEqual([["P1", "current", "none"], [["L1", 1]]]);
    rerender({ revisionNo: null, refresh: 1 });
    expect([now(), reads().length]).toEqual([["loading", "current", "none"], 1]);
  });

  it("useRevisionPhotos_olderAnswer_dropped: the answer of a read that another one followed changes nothing, whether it comes before or after the later one", async () => {
    const answer = heldAnswers();
    const { now, rerender } = readPhotos(2);
    rerender({ revisionNo: 2, refresh: 1 });
    rerender({ revisionNo: 2, refresh: 2 });
    await answer(0, listOf("P1"));
    expect(now()).toEqual(["loading", "current", "none"]);
    await answer(2, listOf("P2", "P3"));
    await answer(1, FAILED);
    expect(now()).toEqual(["P2 P3", "current", "none"]);
  });

  it("useRevisionPhotos_otherRevision_neverUnderItsNumber: the list of one revision is not shown for another one, whose own read starts as a first one", async () => {
    const answer = heldAnswers();
    const { now, rerender } = readPhotos(2);
    await answer(0, listOf("P1"));
    rerender({ revisionNo: 3, refresh: 0 });
    expect(now()).toEqual(["loading", "current", "none"]);
    await answer(1, FAILED);
    expect([now(), reads()[1]]).toEqual([["error", "current", "none"], ["L1", 3]]);
  });

  it("useRevisionPhotos_routeLeft_listDropped: a page that Next keeps hidden holds no list; shown again, it reads it as the first time", async () => {
    const answer = heldAnswers();
    function Probe() {
      return <p>{said(useRevisionPhotos("L1", 2, 0)).join(", ")}</p>;
    }
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Probe />
      </Activity>
    );
    const view = render(page("visible"));
    await answer(0, listOf("P1"));
    expect(screen.queryByText("P1, current, none")).not.toBeNull();
    view.rerender(page("hidden"));
    view.rerender(page("visible"));
    expect([view.container.textContent, reads().length]).toEqual(["loading, current, none", 2]);
    await answer(1, listOf("P2"));
    expect(view.container.textContent).toBe("P2, current, none");
  });
});
