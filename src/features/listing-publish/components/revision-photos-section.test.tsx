import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingPhotoItem, ListingRevisionPhotos } from "../types";

// The edge only: the photo calls, and the upload flow, so an upload ends as a case says and no file is hashed.
vi.mock("../services/photo-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/photo-api")>()),
  getListingRevisionPhotos: vi.fn(),
  getListingPhotographers: vi.fn(),
  createListingPhoto: vi.fn(),
  removeListingPhoto: vi.fn(),
}));
vi.mock("../lib/photo-upload-flow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/photo-upload-flow")>()),
  uploadPhoto: vi.fn(),
}));

import { captureWindow } from "../lib/photo-form";
import type { PhotoAnswer } from "../lib/photo-text";
import { type PhotoUploadOutcome, uploadPhoto } from "../lib/photo-upload-flow";
import { getListingPhotographers, getListingRevisionPhotos, removeListingPhoto } from "../services/photo-api";

import { RevisionPhotosSection } from "./revision-photos-section";

const p = en.ListingPublish.photos;
const LISTING_ID = "01JG000000000000000000000L";
const SALE = { userId: "01JS000000000000000000000S", displayName: "Nguyễn Văn A" };

const RECEIVED: ListingPhotoItem = {
  photoId: "01JP000000000000000000000A",
  status: "RECEIVED",
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: "Phòng khách",
  capturedOn: "2026-12-21",
  photographerId: SALE.userId,
  photographerName: SALE.displayName,
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: null,
  sizeBytes: 4,
  cover: false,
};
const WAITING: ListingPhotoItem = {
  ...RECEIVED,
  photoId: "01JP000000000000000000000B",
  status: "AWAITING_CONTENT",
  spaceLabel: "KITCHEN",
  caption: null,
  photographerName: null,
  uploadDeadline: "2026-12-21T04:00:00Z",
};

const read = (photos: ListingPhotoItem[], patch: Partial<ListingRevisionPhotos> = {}): ApiResult<ListingRevisionPhotos> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: {
    revisionNo: 2,
    photos,
    consent: { interior: true, exterior: false, advertisingAllowed: true },
    limit: 20,
    mayUpload: true,
    intakePaused: false,
    servingEnabled: true,
    ...patch,
  },
});
const http = (status: number, code: string): PhotoAnswer => ({ ok: false, kind: "http", status, code, fieldErrors: [] });
const NETWORK = { ok: false, kind: "network" } as const;
const REMOVED = { ok: true, status: 204, replayed: false, data: undefined } as const;

/** Lets every answer already given reach the screen. */
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

type Props = { viewerMayDraft?: boolean; isDraft?: boolean };

/** The page around the section: a photo change moves the page's `refresh` in the same handler, as the page does. */
function Page({ viewerMayDraft = true, isDraft = true, changed }: Props & { changed: () => void }) {
  const [refresh, setRefresh] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setRefresh((count) => count + 1)}>
        page re-read
      </button>
      <RevisionPhotosSection
        listingId={LISTING_ID}
        revisionNo={2}
        viewerMayDraft={viewerMayDraft}
        isDraft={isDraft}
        refresh={refresh}
        onPhotosChanged={() => {
          changed();
          setRefresh((count) => count + 1);
        }}
      />
    </>
  );
}

function renderSection(props: Props = {}) {
  const changed = vi.fn<() => void>();
  const page = (next: Props) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Page {...next} changed={changed} />
    </NextIntlClientProvider>
  );
  const view = render(page(props));
  return { ...view, changed, rerenderWith: (next: Props) => view.rerender(page(next)) };
}

const section = () => screen.getByRole("region", { name: p.heading });
const button = (name: string) => within(section()).queryByRole("button", { name }) as HTMLButtonElement | null;
const tiles = () => within(within(section()).getByRole("list")).getAllByRole("listitem");
const reads = () => vi.mocked(getListingRevisionPhotos).mock.calls.length;

/** Opens the form, fills every field and sends it; the mocked flow answers `ending`, reading again as the real one. */
async function upload(ending: PhotoUploadOutcome | Promise<PhotoUploadOutcome>) {
  vi.mocked(uploadPhoto).mockImplementationOnce(async (_input, deps) => {
    const outcome = await ending;
    if (outcome.kind === "received") deps.readAgain();
    return outcome;
  });
  fireEvent.click(button(p.add) as HTMLButtonElement);
  await settle();
  fireEvent.change(screen.getByLabelText(p.form.file), { target: { files: [new File(["abc"], "bep.jpg", { type: "image/jpeg" })] } });
  fireEvent.change(screen.getByLabelText(p.form.photographer), { target: { value: SALE.userId } });
  fireEvent.change(screen.getByLabelText(p.form.capturedOn), { target: { value: captureWindow().latest } });
  fireEvent.change(screen.getByLabelText(p.form.spaceLabel), { target: { value: "KITCHEN" } });
  for (const name of [p.form.takenAtUnit, p.form.unitUnoccupied, p.form.takenWhilePermitted]) {
    fireEvent.click(screen.getByRole("checkbox", { name }));
  }
  fireEvent.click(button(p.form.submit) as HTMLButtonElement);
  await settle();
  expect(uploadPhoto).toHaveBeenCalled();
}

describe("RevisionPhotosSection (listing-publish E06-S11, spec section 6, S11-AC-13, S11-AC-14, E06S11-P14, P17)", () => {
  beforeEach(() => {
    vi.mocked(getListingRevisionPhotos).mockReset();
    vi.mocked(removeListingPhoto).mockReset();
    vi.mocked(uploadPhoto).mockReset();
    vi.mocked(getListingPhotographers).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [SALE] } });
  });

  it("revisionPhotosSection_loading_loadingLine: the revision's photos are read once and the section says so until the answer", async () => {
    vi.mocked(getListingRevisionPhotos).mockReturnValueOnce(new Promise(() => undefined));
    renderSection();
    await settle();
    expect(within(section()).getByRole("status").textContent).toBe(p.loading);
    expect(vi.mocked(getListingRevisionPhotos).mock.calls).toEqual([[LISTING_ID, 2]]);
    expect(within(section()).queryAllByRole("button")).toEqual([]);
  });

  it("revisionPhotosSection_empty_emptyLineAndAdd: no photo yet: the line, what the agreement allows, the count, and Add photo when the server says the viewer may", async () => {
    vi.mocked(getListingRevisionPhotos)
      .mockResolvedValueOnce(read([]))
      .mockResolvedValueOnce(read([], { mayUpload: false, consent: { interior: false, exterior: false, advertisingAllowed: true } }));
    renderSection();
    await settle();
    for (const text of [p.empty, p.consent.interiorOn, p.consent.exteriorOff, "0 of 20 photos"]) expect(within(section()).queryByText(text), text).not.toBeNull();
    expect(button(p.add)).not.toBeNull();
    expect(within(section()).queryByRole("status")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "page re-read" }));
    await settle();
    expect(within(section()).queryByText(p.consent.interiorOff)).not.toBeNull();
    expect(button(p.add)).toBeNull();
  });

  it("revisionPhotosSection_readFails_tryAgainReads: a failed first read says so and Try again reads again; a session answer and the one 404 show nothing", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(http(500, "INTERNAL_ERROR")).mockResolvedValueOnce(read([RECEIVED]));
    const first = renderSection();
    await settle();
    expect(within(section()).getByRole("alert").textContent).toBe(p.readFailed);
    fireEvent.click(button(p.retry) as HTMLButtonElement);
    await settle();
    expect([reads(), tiles().length, within(section()).queryByRole("alert")]).toEqual([2, 1, null]);
    first.unmount();

    for (const answer of [http(404, "NOT_FOUND"), { ok: false, kind: "signed-out" } as const]) {
      vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(answer);
      const view = renderSection();
      await settle();
      expect(screen.queryByRole("region", { name: p.heading })).toBeNull();
      view.unmount();
    }
  });

  it("revisionPhotosSection_items_tileFields: each photo's space, status, caption as text, day and photographer; no image and no link", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([RECEIVED, WAITING, { ...RECEIVED, photoId: "01JP000000000000000000000C", caption: "<img src=x>" }]));
    renderSection();
    await settle();
    const lines = (tile: HTMLElement) => ["Living room", "Kitchen", "Received", "Waiting for the file", "Phòng khách", "<img src=x>", "Taken on Dec 21, 2026", "Photographer: Nguyễn Văn A", "Photographer: A staff member"].filter((text) => within(tile).queryByText(text) !== null);
    expect(tiles().map(lines)).toEqual([
      ["Living room", "Received", "Phòng khách", "Taken on Dec 21, 2026", "Photographer: Nguyễn Văn A"],
      ["Kitchen", "Waiting for the file", "Taken on Dec 21, 2026", "Photographer: A staff member"],
      ["Living room", "Received", "<img src=x>", "Taken on Dec 21, 2026", "Photographer: Nguyễn Văn A"],
    ]);
    expect(within(section()).queryByText("3 of 20 photos")).not.toBeNull();
    expect([section().querySelector("img"), within(section()).queryByRole("link")]).toEqual([null, null]);
  });

  it("revisionPhotosSection_refreshMoves_listReadAgain: each re-read of the page reads the photos again, keeping the tiles and an open form until the answer and through a failure", async () => {
    let answer: (value: ApiResult<ListingRevisionPhotos>) => void = () => undefined;
    vi.mocked(getListingRevisionPhotos)
      .mockResolvedValueOnce(read([RECEIVED]))
      .mockReturnValueOnce(new Promise((done) => (answer = done)))
      .mockResolvedValueOnce(NETWORK);
    renderSection();
    await settle();
    fireEvent.click(button(p.add) as HTMLButtonElement);
    await settle();
    fireEvent.change(screen.getByLabelText(p.form.caption), { target: { value: "Bếp" } });

    const caption = () => (screen.queryByLabelText(p.form.caption) as HTMLInputElement | null)?.value;
    fireEvent.click(screen.getByRole("button", { name: "page re-read" }));
    await settle();
    expect([reads(), tiles().length, caption(), within(section()).queryByText(p.loading)]).toEqual([2, 1, "Bếp", null]);
    answer(read([RECEIVED, WAITING]));
    await settle();
    expect([tiles().length, caption()]).toEqual([2, "Bếp"]);
    fireEvent.click(screen.getByRole("button", { name: "page re-read" }));
    await settle();
    expect([reads(), tiles().length, caption(), within(section()).queryByText(p.readFailed)]).toEqual([3, 2, "Bếp", null]);
  });

  it("revisionPhotosSection_receivedUpload_onPhotosChangedOnce: a received photo closes the form, is told to the page once, and the list is read once more", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([])).mockResolvedValueOnce(read([RECEIVED]));
    const { changed } = renderSection();
    await settle();
    await upload({ kind: "received" });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(reads()).toBe(2);
    expect(within(tiles()[0]).queryByText("Received")).not.toBeNull();
    expect([button(p.form.submit), button(p.add) !== null]).toEqual([null, true]);
    expect(document.activeElement).toBe(within(section()).getByRole("heading", { name: p.heading }));
  });

  it("revisionPhotosSection_removal_onPhotosChangedOnce: Remove sends one removal of that photo, tells the page once and reads the list once more", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([RECEIVED, WAITING])).mockResolvedValueOnce(read([RECEIVED]));
    let answer: (value: ApiResult<unknown>) => void = () => undefined;
    vi.mocked(removeListingPhoto).mockReturnValueOnce(new Promise((done) => (answer = done)));
    const { changed } = renderSection();
    await settle();
    fireEvent.click(button("Remove photo 2") as HTMLButtonElement);
    // While it runs no second removal starts.
    expect([button("Remove photo 1")?.disabled, button("Remove photo 2")?.disabled]).toEqual([true, true]);
    fireEvent.click(button("Remove photo 1") as HTMLButtonElement);
    answer(REMOVED);
    await settle();
    expect(vi.mocked(removeListingPhoto).mock.calls).toEqual([[LISTING_ID, 2, WAITING.photoId]]);
    expect([changed.mock.calls.length, reads(), tiles().length]).toEqual([1, 2, 1]);
    expect(document.activeElement).toBe(within(section()).getByRole("heading", { name: p.heading }));
    expect(button("Remove photo 1")?.disabled).toBe(false);
  });

  it("revisionPhotosSection_refusal_noOnPhotosChanged: a refused create and a refused removal read their sentence and the section's own list again; the page is not told", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValue(read([RECEIVED]));
    const { changed } = renderSection();
    await settle();
    await upload({ kind: "refused", step: "create", answer: http(409, "PHOTO_PERMISSION_OFF") });
    expect(within(section()).getByRole("alert").textContent).toBe(p.refusals.PHOTO_PERMISSION_OFF);
    expect(reads()).toBe(2);
    fireEvent.click(button(p.form.cancel) as HTMLButtonElement);

    vi.mocked(removeListingPhoto).mockResolvedValueOnce(http(409, "REVISION_NOT_DRAFT"));
    fireEvent.click(button("Remove photo 1") as HTMLButtonElement);
    await settle();
    const alert = within(section()).getByRole("alert");
    expect(alert.textContent).toBe(en.ListingPublish.revision.answers.notDraft);
    expect(document.activeElement?.contains(alert)).toBe(true);
    expect([reads(), changed.mock.calls.length]).toEqual([3, 0]);

    // The next removal that lands takes the sentence away.
    vi.mocked(removeListingPhoto).mockResolvedValueOnce(REMOVED);
    fireEvent.click(button("Remove photo 1") as HTMLButtonElement);
    await settle();
    expect([within(section()).queryByRole("alert"), changed.mock.calls.length]).toEqual([null, 1]);
  });

  it.each([
    { row: "refused", answer: http(503, "MEDIA_SERVER_BUSY") },
    { row: "no answer", answer: NETWORK },
  ])(
    "revisionPhotosSection_putRefusedOrFailed_ownListReadAgainOnly: $row: the list is read a second time and shows the photo waiting for its file with Remove; the form stays open though nothing more may be added, and the page is not told",
    async ({ answer }) => {
      vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([])).mockResolvedValueOnce(read([WAITING], { mayUpload: false }));
      const { changed } = renderSection();
      await settle();
      await upload({ kind: "refused", step: "content", answer });
      expect(reads()).toBe(2);
      expect(within(tiles()[0]).queryByText("Waiting for the file")).not.toBeNull();
      expect(button("Remove photo 1")).not.toBeNull();
      expect([button(p.form.submit) !== null, (screen.getByLabelText(p.form.spaceLabel) as HTMLSelectElement).value]).toEqual([true, "KITCHEN"]);
      expect(changed).not.toHaveBeenCalled();
    },
  );

  it("revisionPhotosSection_notDrafterOrSubmitted_noCommands: a reader who is no drafter and a revision that is no Draft see the photos without Add or Remove", async () => {
    for (const props of [{ viewerMayDraft: false }, { isDraft: false }]) {
      vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([RECEIVED], { mayUpload: false }));
      const view = renderSection(props);
      await settle();
      expect(tiles()).toHaveLength(1);
      expect(within(section()).queryAllByRole("button")).toEqual([]);
      view.unmount();
    }

    // Submitted while the form is open and the last list still says the viewer may add: the commands go at once.
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([RECEIVED]));
    const view = renderSection();
    await settle();
    fireEvent.click(button(p.add) as HTMLButtonElement);
    await settle();
    expect(button(p.form.submit)).not.toBeNull();
    view.rerenderWith({ isDraft: false });
    expect(within(section()).queryAllByRole("button")).toEqual([]);
  });

  it.each([
    { row: "received", outcome: { kind: "received" } as const },
    { row: "refused", outcome: { kind: "refused", step: "content", answer: NETWORK } as const },
  ])(
    "revisionPhotosSection_answerWhileElsewhere_focusStays: $row: an upload that ends while the person works elsewhere on the page leaves their focus where it is",
    async ({ outcome }) => {
      vi.mocked(getListingRevisionPhotos).mockResolvedValue(read([WAITING]));
      let end: (value: PhotoUploadOutcome) => void = () => undefined;
      renderSection();
      await settle();
      await upload(new Promise((done) => (end = done)));
      const elsewhere = screen.getByRole("button", { name: "page re-read" });
      elsewhere.focus();
      end(outcome);
      await settle();
      expect(reads()).toBe(2);
      expect(document.activeElement).toBe(elsewhere);
    },
  );

  it("revisionPhotosSection_keyboard_addAndRemoveReachable: Remove and Add photo are buttons in the tab order, each named, after the photo they act on; Add moves the focus into the form and Cancel brings it back", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValue(read([RECEIVED, WAITING]));
    renderSection();
    await settle();
    const stops = within(section()).getAllByRole("button") as HTMLButtonElement[];
    expect(stops.map((stop) => [stop.tagName, stop.getAttribute("aria-label") ?? stop.textContent, stop.tabIndex, stop.disabled])).toEqual([
      ["BUTTON", "Remove photo 1", 0, false],
      ["BUTTON", "Remove photo 2", 0, false],
      ["BUTTON", p.add, 0, false],
    ]);
    expect(stops.slice(0, 2).map((stop) => stop.textContent)).toEqual([p.remove, p.remove]);

    fireEvent.click(button(p.add) as HTMLButtonElement);
    await settle();
    expect(document.activeElement).toBe(screen.getByLabelText(p.form.file));
    fireEvent.click(button(p.form.cancel) as HTMLButtonElement);
    expect(document.activeElement).toBe(button(p.add));
  });
});

describe("RevisionPhotosSection while the files are checked (listing-publish E06-S12, spec section 6, S12-AC-14, S12-AC-17, SV-389 item 2)", () => {
  const OUTDATED = "The list could not be refreshed. What you see may be out of date.";
  const READY: ListingPhotoItem = { ...RECEIVED, photoId: "01JP000000000000000000000R", status: "READY" };

  const alerts = () => within(section()).queryAllByRole("alert").map((alert) => alert.textContent);
  /** The words under each tile's space name: the status, then every line below it. */
  const states = () => tiles().map((tile) => [tile.querySelector("span + span")?.textContent, ...[...tile.querySelectorAll("p")].map((line) => line.textContent)]);
  const statuses = () => states().map(([status]) => status);
  const pageReread = () => fireEvent.click(screen.getByRole("button", { name: "page re-read" }));
  /** Lets `seconds` of the fake clock pass, with every answer given meanwhile. */
  const pass = (seconds: number) => act(async () => void (await vi.advanceTimersByTimeAsync(seconds * 1_000)));

  /** One read of the list whose answer the case gives when it wants. */
  function heldRead() {
    let give: (value: ApiResult<ListingRevisionPhotos>) => void = () => undefined;
    vi.mocked(getListingRevisionPhotos).mockReturnValueOnce(new Promise((done) => (give = done)));
    return (value: ApiResult<ListingRevisionPhotos>) => act(async () => give(value));
  }

  beforeEach(() => {
    vi.mocked(getListingRevisionPhotos).mockReset();
    vi.mocked(removeListingPhoto).mockReset().mockResolvedValue(REMOVED);
    vi.mocked(uploadPhoto).mockReset();
    vi.mocked(getListingPhotographers).mockReset().mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [SALE] } });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("revisionPhotosSection_eachStatus_badgeAndNote: each photo reads its status and, under it, the check that runs, why it was refused or the way out; every one counts and can be removed", async () => {
    const photos: [Partial<ListingPhotoItem>, string, string | null][] = [
      [{ status: "AWAITING_CONTENT" }, "Waiting for the file", null],
      [{ status: "RECEIVED" }, "Received", "The file is being checked."],
      [{ status: "RECEIVED", processingDelayed: true }, "Received", "The check takes longer than usual. It goes on by itself."],
      [{ status: "READY" }, "Ready", null],
      [{ status: "REJECTED", rejectionReason: "MALWARE_DETECTED" }, "Not accepted", "The file did not pass the security check."],
      [{ status: "FAILED" }, "Not processed", "The photo could not be processed. Remove it and add the photo again."],
    ];
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read(photos.map(([patch], index) => ({ ...RECEIVED, photoId: `photo-${index}`, ...patch }))));
    renderSection();
    await settle();
    const rest = ["Phòng khách", "Taken on Dec 21, 2026", "Photographer: Nguyễn Văn A"];
    expect(states()).toEqual(photos.map(([, status, note]) => [status, ...(note === null ? [] : [note]), ...rest]));
    expect(within(section()).queryByText("6 of 20 photos")).not.toBeNull();
    expect(photos.map((_photo, index) => button(`Remove photo ${index + 1}`) !== null)).toEqual(photos.map(() => true));
    // The list is no live region: a poll is not read out.
    expect(tiles()[0].closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });

  it("revisionPhotosSection_received_becomesReadyByItself: a photo being checked changes its status without a reload; the page is not told, and the reads end with the check", async () => {
    vi.useFakeTimers();
    vi.mocked(getListingRevisionPhotos)
      .mockResolvedValueOnce(read([RECEIVED]))
      .mockResolvedValueOnce(read([RECEIVED]))
      .mockResolvedValue(read([{ ...RECEIVED, status: "READY" }]));
    const { changed } = renderSection();
    await pass(0);
    await pass(3);
    expect([reads(), states()[0].slice(0, 2)]).toEqual([2, ["Received", "The file is being checked."]]);
    await pass(3);
    expect([reads(), states()[0].slice(0, 2)]).toEqual([3, ["Ready", "Phòng khách"]]);
    await pass(600);
    expect([reads(), changed.mock.calls.length]).toEqual([3, 0]);
  });

  it("revisionPhotosSection_pollBeforeRemoval_removedPhotoStaysAway: a poll that began before a removal and answers after the list read for it does not bring the photo back", async () => {
    vi.useFakeTimers();
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([RECEIVED, READY]));
    const answerPoll = heldRead();
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([READY]));
    renderSection();
    await pass(0);
    await pass(3);
    expect(reads()).toBe(2);
    fireEvent.click(button("Remove photo 1") as HTMLButtonElement);
    await pass(0);
    expect([reads(), statuses()]).toEqual([3, ["Ready"]]);
    await answerPoll(read([RECEIVED, READY]));
    await pass(60);
    expect([reads(), statuses()]).toEqual([3, ["Ready"]]);
  });

  it.each([{ command: "upload" }, { command: "removal" }])(
    "revisionPhotosSection_rereadFailsAfterUploadOrRemoval_sentenceAndTryAgain: $command: the old list stays under a sentence that it may be out of date; Try again reads without dropping it, and the read that works takes the sentence away",
    async ({ command }) => {
      vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([READY, WAITING])).mockResolvedValueOnce(NETWORK);
      const { changed } = renderSection();
      await settle();
      if (command === "upload") await upload({ kind: "received" });
      else {
        fireEvent.click(button("Remove photo 2") as HTMLButtonElement);
        await settle();
      }
      expect([changed.mock.calls.length, reads(), alerts(), statuses()]).toEqual([1, 2, [OUTDATED], ["Ready", "Waiting for the file"]]);

      // It fails once more: the sentence and the list stay.
      vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(http(500, "INTERNAL_ERROR"));
      const tryAgain = button(p.retry) as HTMLButtonElement;
      tryAgain.focus();
      fireEvent.click(tryAgain);
      await settle();
      expect([reads(), alerts(), tiles().length, document.activeElement === button(p.retry)]).toEqual([3, [OUTDATED], 2, true]);

      const answer = heldRead();
      fireEvent.click(button(p.retry) as HTMLButtonElement);
      await settle();
      expect([reads(), tiles().length, within(section()).queryByText(p.loading)]).toEqual([4, 2, null]);
      await answer(read([READY]));
      expect([alerts(), button(p.retry), statuses()]).toEqual([[], null, ["Ready"]]);
      // The button that held the focus is gone.
      expect(document.activeElement).toBe(within(section()).getByRole("heading", { name: p.heading }));
      expect(changed).toHaveBeenCalledTimes(1);
    },
  );

  it("revisionPhotosSection_rereadFailedThenPollWorks_sentenceGone: the sentence also goes with a poll that works, not with one that fails, and the focus stays where the person works", async () => {
    vi.useFakeTimers();
    vi.mocked(getListingRevisionPhotos)
      .mockResolvedValueOnce(read([RECEIVED, READY]))
      .mockResolvedValueOnce(NETWORK)
      .mockResolvedValueOnce(NETWORK)
      .mockResolvedValue(read([RECEIVED]));
    renderSection();
    await pass(0);
    fireEvent.click(button("Remove photo 2") as HTMLButtonElement);
    await pass(0);
    expect([reads(), alerts()]).toEqual([2, [OUTDATED]]);
    await pass(3);
    expect([reads(), alerts()]).toEqual([3, [OUTDATED]]);
    const elsewhere = screen.getByRole("button", { name: "page re-read" });
    elsewhere.focus();
    await pass(3);
    expect([reads(), alerts(), statuses()]).toEqual([4, [], ["Received"]]);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("revisionPhotosSection_pollFails_nothingShown: a poll that fails leaves the list as it is, says nothing and is followed by the next", async () => {
    vi.useFakeTimers();
    vi.mocked(getListingRevisionPhotos)
      .mockResolvedValueOnce(read([RECEIVED]))
      .mockResolvedValueOnce(NETWORK)
      .mockResolvedValueOnce(http(500, "INTERNAL_ERROR"))
      .mockResolvedValue(read([READY]));
    renderSection();
    for (const expected of [1, 2, 3]) {
      await pass(expected === 1 ? 0 : 3);
      expect([reads(), alerts(), button(p.retry), statuses()]).toEqual([expected, [], null, ["Received"]]);
    }
    await pass(3);
    expect([reads(), statuses()]).toEqual([4, ["Ready"]]);
  });

  it("revisionPhotosSection_pageReadFails_nothingShown: a read only the page asked for that fails leaves the list as it is and says nothing", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([READY])).mockResolvedValueOnce(NETWORK);
    renderSection();
    await settle();
    pageReread();
    await settle();
    expect([reads(), alerts(), button(p.retry), statuses()]).toEqual([2, [], null, ["Ready"]]);
  });

  it("revisionPhotosSection_pageReadReplacesCommandRead_oneReadStillOwed: a read of the page that replaces the one after a command answers for both: when it fails the sentence is shown, and the replaced answer is dropped", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([READY, WAITING]));
    const answerCommandRead = heldRead();
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(NETWORK).mockResolvedValueOnce(NETWORK).mockResolvedValueOnce(read([READY]));
    renderSection();
    await settle();
    fireEvent.click(button("Remove photo 2") as HTMLButtonElement);
    await settle();
    // The section's step and the page's together are one read.
    expect([reads(), alerts()]).toEqual([2, []]);
    pageReread();
    await settle();
    expect([reads(), alerts(), tiles().length]).toEqual([3, [OUTDATED], 2]);
    await answerCommandRead(read([]));
    expect([alerts(), tiles().length]).toEqual([[OUTDATED], 2]);

    // The duty is paid: the sentence stays through another failure of the page's and goes with its next read that works.
    pageReread();
    await settle();
    expect([reads(), alerts()]).toEqual([4, [OUTDATED]]);
    pageReread();
    await settle();
    expect([reads(), alerts(), statuses()]).toEqual([5, [], ["Ready"]]);
  });

  it.each([
    { row: "the listing is out of reach", answer: http(404, "NOT_FOUND") },
    { row: "the session ended", answer: { ok: false, kind: "signed-out" } as const },
  ])("revisionPhotosSection_hiddenAnswer_replacesListAndEndsPolling: $row: a poll's answer takes the section away, and nothing is read any more", async ({ answer }) => {
    vi.useFakeTimers();
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(read([RECEIVED])).mockResolvedValue(answer);
    renderSection();
    await pass(0);
    expect(statuses()).toEqual(["Received"]);
    await pass(3);
    expect([reads(), screen.queryByRole("region", { name: p.heading })]).toEqual([2, null]);
    await pass(600);
    expect(reads()).toBe(2);
  });
});
