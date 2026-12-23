import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import { type PhotoListRead, photosModel, type PhotosReady } from "../lib/photo-model";
import type { ListingPhotoItem, ListingRevisionPhotos } from "../types";

// The edge only: the image read, which never settles here, so no request leaves the test.
vi.mock("../services/photo-image-transport", () => ({ getListingPhotoImage: vi.fn(() => new Promise<never>(() => undefined)) }));

import { ReviewPhotosSection } from "./review-photos-section";

const LIVING_ROOM: ListingPhotoItem = {
  photoId: "P1",
  status: "READY",
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: "Phòng khách <b>rộng</b>",
  capturedOn: "2026-12-21",
  photographerId: "S1",
  photographerName: "Nguyễn Văn A",
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: null,
  sizeBytes: 4,
  cover: true,
};
const OUTSIDE: ListingPhotoItem = { ...LIVING_ROOM, photoId: "P2", spaceLabel: "EXTERIOR", caption: null, capturedOn: "2026-12-20", photographerName: null, cover: false };
const NOT_COVERED = "Not covered by the consent now";
const RIGHT_OFF = "This unit may not be advertised now. Check the brokerage agreement.";

/** The list as the page read it: two photos, of which the consent covers the first. */
function listOf(patch: Partial<ListingRevisionPhotos> = {}): PhotosReady {
  const data: ListingRevisionPhotos = {
    revisionNo: 2,
    photos: [LIVING_ROOM, OUTSIDE],
    consent: { interior: true, exterior: false, advertisingAllowed: true },
    limit: 20,
    mayUpload: false,
    intakePaused: false,
    servingEnabled: true,
    ...patch,
  };
  return photosModel({ ok: true, status: 200, replayed: false, data }) as PhotosReady;
}

function renderSection(first: Partial<PhotoListRead>) {
  const onRetry = vi.fn<() => void>();
  const section = (read: Partial<PhotoListRead>) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ReviewPhotosSection listingId="L1" photos={{ model: null, outdated: false, retry: "none", onRetry, ...read }} />
    </NextIntlClientProvider>
  );
  const view = render(section(first));
  return { container: view.container, onRetry, become: (next: Partial<PhotoListRead>) => view.rerender(section(next)) };
}
const region = () => screen.getByRole("region", { name: "Photos" });
const tiles = () => within(region()).queryAllByRole("listitem");
const tryAgain = () => within(region()).queryByRole("button", { name: "Try again" });

describe("ReviewPhotosSection (listing-publish E06-S13, US-4 AC-2, spec section 6, S13-AC-9)", () => {
  it("reviewPhotosSection_eachState_itsText: loading; failed with 'Try again', whose focus goes to the heading when the list answers; a list that may be out of date stays; no photo; nothing at all for a session answer", () => {
    const { container, onRetry, become } = renderSection({});
    expect(within(region()).getByRole("status").textContent).toBe("Loading the photos…");

    become({ model: { kind: "error" } });
    expect(within(region()).getByRole("alert").textContent).toBe("The photos could not be loaded.");
    tryAgain()?.focus();
    fireEvent.click(tryAgain() as HTMLElement);
    expect(onRetry).toHaveBeenCalledTimes(1);
    become({ model: { kind: "error" }, retry: "running" });
    expect(within(region()).getByRole("status").textContent).toBe("Trying again…");

    become({ model: listOf() });
    expect([within(region()).queryByRole("alert"), tiles().length]).toEqual([null, 2]);
    expect(document.activeElement).toBe(within(region()).getByRole("heading", { name: "Photos" }));

    become({ model: listOf(), outdated: true });
    expect(within(region()).getByRole("alert").textContent).toBe("The list could not be refreshed. What you see may be out of date.");
    expect([tiles().length, tryAgain() === null]).toEqual([2, false]);

    become({ model: listOf({ photos: [] }) });
    expect(region().textContent).toBe("PhotosThis revision has no photos.");
    become({ model: { kind: "hidden" } });
    expect(container.textContent).toBe("");
  });

  it("reviewPhotosSection_ready_labelPhotographerDayCaptionCoverNoCommands: each photo in the Sale's order with its label, cover mark, consent mark, caption as text, day and photographer; the only command is 'Open photo'", () => {
    renderSection({ model: listOf() });
    expect(tiles().map((tile) => [...tile.querySelectorAll("p")].map((line) => line.textContent))).toEqual([
      ["Phòng khách <b>rộng</b>", "Taken on Dec 21, 2026", "Photographer: Nguyễn Văn A"],
      ["Taken on Dec 20, 2026", "Photographer: A staff member"],
    ]);
    expect(tiles().map((tile) => ["Living room", "Exterior", "Cover", NOT_COVERED].filter((text) => within(tile).queryByText(text) !== null))).toEqual([
      ["Living room", "Cover"],
      ["Exterior", NOT_COVERED],
    ]);
    expect(within(region()).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Open photo 1", "Open photo 2"]);
    expect(within(region()).queryByRole("link")).toBeNull();
    expect(within(region()).queryByText(RIGHT_OFF)).toBeNull();
  });

  it("reviewPhotosSection_rightOff_oneSentence: when the unit may not be advertised now one sentence says so for the whole section and no photo carries the consent mark", () => {
    renderSection({ model: listOf({ consent: { interior: false, exterior: false, advertisingAllowed: false } }) });
    expect(within(region()).getAllByText(RIGHT_OFF).length).toBe(1);
    expect([tiles().length, within(region()).queryAllByText(NOT_COVERED).length]).toEqual([2, 0]);
  });
});
