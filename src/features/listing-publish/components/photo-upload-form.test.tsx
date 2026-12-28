import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult, SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingPhotographer, ListingPhotoItem } from "../types";

// The edge only: the signed-in user, the photo calls, the content upload and the hash of the file, whose real path is
// tested in photo-form.test.ts. The upload flow, the checks, the schema and the texts are the real ones.
const { session } = vi.hoisted(() => ({
  session: { status: "signed-in", user: { userId: "01JS000000000000000000000S" } as { userId: string } | null },
}));
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => session as SessionSnapshot,
}));
vi.mock("../services/photo-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/photo-api")>()),
  createListingPhoto: vi.fn(),
  getListingPhotographers: vi.fn(),
}));
vi.mock("../services/photo-upload-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/photo-upload-transport")>()),
  uploadPhotoContent: vi.fn(),
}));
vi.mock("../lib/photo-form", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/photo-form")>()),
  sha256OfFile: vi.fn(),
}));

import { captureWindow, MAX_PHOTO_BYTES, sha256OfFile } from "../lib/photo-form";
import { createListingPhoto, getListingPhotographers } from "../services/photo-api";
import { type PhotoContentInput, uploadPhotoContent } from "../services/photo-upload-transport";

import { PhotoUploadForm } from "./photo-upload-form";

const p = en.ListingPublish.photos;
const LISTING_ID = "01JG000000000000000000000L";
const PHOTO_ID = "01JP000000000000000000000P";
const CALLER: ListingPhotographer = { userId: "01JS000000000000000000000S", displayName: "Nguyễn Văn A" };
const OTHER: ListingPhotographer = { userId: "01JS000000000000000000000T", displayName: "Trần Thị B" };
const FAILED = en.ListingPublish.revision.answers.failed;
const { busy: BUSY, unknown: UNKNOWN } = en.ListingPublish.unsure;
const TODAY = captureWindow().latest;

const fileNamed = (name: string) => new File([new Uint8Array([1, 2, 3, 4])], name, { type: "image/jpeg" });
const FILE = fileNamed("phong-khach.jpg");

const item = (status: ListingPhotoItem["status"]): ListingPhotoItem => ({
  photoId: PHOTO_ID,
  status,
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: null,
  capturedOn: TODAY,
  photographerId: CALLER.userId,
  photographerName: CALLER.displayName,
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: null,
  sizeBytes: 4,
  cover: false,
});
type Answer = ApiResult<ListingPhotoItem>;
const CREATED: Answer = { ok: true, status: 201, replayed: false, data: item("AWAITING_CONTENT") };
const RECEIVED: Answer = { ok: true, status: 202, replayed: false, data: item("RECEIVED") };
const NETWORK: Answer = { ok: false, kind: "network" };
const refused = (status: number, code: string, fields: string[] = []): Answer => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "the server's own words" })),
});
const staff = (items: ListingPhotographer[]): ApiResult<{ items: ListingPhotographer[] }> => ({ ok: true, status: 200, replayed: false, data: { items } });

/** Lets every answer already given reach the screen. */
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const select = (label: string) => screen.getByLabelText(label) as unknown as HTMLSelectElement;
const statement = (label: string) => screen.getByRole("checkbox", { name: label }) as HTMLInputElement;
const send = () => fireEvent.click(screen.getByRole("button", { name: p.form.submit }));
const pick = (file: File) => fireEvent.change(field(p.form.file), { target: { files: [file] } });
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const bodies = () => vi.mocked(createListingPhoto).mock.calls.map(([, , body]) => body);

async function renderForm({ exteriorAllowed = true } = {}) {
  const spies = { onReceived: vi.fn<() => void>(), onEnded: vi.fn<() => void>(), onCancel: vi.fn<() => void>() };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PhotoUploadForm listingId={LISTING_ID} revisionNo={2} exteriorAllowed={exteriorAllowed} {...spies} />
    </NextIntlClientProvider>,
  );
  await settle();
  return { ...view, ...spies };
}

/** Every field but the photographer, who is the caller, preselected: a photo of the living room, taken today. */
function complete() {
  pick(FILE);
  type(p.form.capturedOn, TODAY);
  type(p.form.spaceLabel, "LIVING_ROOM");
  for (const label of [p.form.takenAtUnit, p.form.unitUnoccupied, p.form.takenWhilePermitted]) fireEvent.click(statement(label));
}

describe("PhotoUploadForm (listing-publish E06-S11, spec section 6, S11-AC-14, E06S11-P17)", () => {
  beforeEach(() => {
    session.user = { userId: CALLER.userId };
    vi.mocked(createListingPhoto).mockReset().mockResolvedValue(CREATED);
    vi.mocked(uploadPhotoContent).mockReset().mockResolvedValue(RECEIVED);
    vi.mocked(getListingPhotographers).mockReset().mockResolvedValue(staff([CALLER, OTHER]));
    vi.mocked(sha256OfFile)
      .mockReset()
      .mockResolvedValue({ hex: "ab".repeat(32), base64: "q6urq6s=" });
  });

  it("photoUploadForm_exteriorWithoutConsent_showsNote: the eight spaces are offered; Exterior alone notes the permission it lacks, and is sent all the same since the server decides", async () => {
    const view = await renderForm({ exteriorAllowed: false });
    expect(within(select(p.form.spaceLabel)).getAllByRole("option").map((option) => option.textContent)).toEqual([
      p.form.choose,
      "Living room",
      "Bedroom",
      "Kitchen",
      "Bathroom",
      "Balcony",
      "Common area",
      "Exterior",
      "Other space",
    ]);
    const noted = (label: string) => {
      type(p.form.spaceLabel, label);
      const note = screen.queryByText(p.form.exteriorNote);
      return note !== null && select(p.form.spaceLabel).getAttribute("aria-describedby") === note.id;
    };
    complete();
    expect([noted("LIVING_ROOM"), noted("EXTERIOR")]).toEqual([false, true]);
    send();
    await settle();
    expect(bodies().map((body) => body.spaceLabel)).toEqual(["EXTERIOR"]);
    view.unmount();

    await renderForm({ exteriorAllowed: true });
    expect(noted("EXTERIOR")).toBe(false);
  });

  it("photoUploadForm_open_callerPreselected: the listing's photographers in their order with the caller chosen; a caller the list does not hold is not", async () => {
    let view = await renderForm();
    expect(getListingPhotographers).toHaveBeenCalledWith(LISTING_ID);
    expect(within(select(p.form.photographer)).getAllByRole("option").map((option) => option.textContent)).toEqual([
      p.form.choose,
      CALLER.displayName,
      OTHER.displayName,
    ]);
    expect(select(p.form.photographer).value).toBe(CALLER.userId);
    view.unmount();

    vi.mocked(getListingPhotographers).mockResolvedValue(staff([OTHER]));
    view = await renderForm();
    expect(select(p.form.photographer).value).toBe("");
    view.unmount();

    session.user = null;
    vi.mocked(getListingPhotographers).mockResolvedValue(staff([CALLER, OTHER]));
    await renderForm();
    expect(select(p.form.photographer).value).toBe("");
  });

  it("photoUploadForm_staffListFails_tryAgainReads: the select waits for the staff list; a failure says so and Try again reads it again, keeping what is filled in", async () => {
    let answer: (value: ApiResult<{ items: ListingPhotographer[] }>) => void = () => undefined;
    vi.mocked(getListingPhotographers).mockReturnValueOnce(new Promise((done) => (answer = done)));
    await renderForm();
    expect([select(p.form.photographer).disabled, screen.queryByText(p.form.photographersLoading) !== null]).toEqual([true, true]);
    type(p.form.caption, "Phòng khách");

    answer({ ok: false, kind: "network" });
    await settle();
    expect(screen.queryByText(p.form.photographersFailed)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: p.retry }));
    await settle();
    expect(getListingPhotographers).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(p.form.photographersFailed)).toBeNull();
    expect([select(p.form.photographer).value, field(p.form.caption).value]).toEqual([CALLER.userId, "Phòng khách"]);
  });

  it("photoUploadForm_clientCheck_sentenceNoRequest: each problem reads its sentence under its field and nothing is sent; the first of them takes the focus", async () => {
    vi.mocked(getListingPhotographers).mockResolvedValue(staff([OTHER]));
    await renderForm();
    send();
    await settle();
    const checks = [
      p.form.fileRequired,
      p.refusals.photographerId.NOT_ACTIVE_STAFF,
      p.form.capturedOnRequired,
      p.form.spaceRequired,
      p.form.statementsRequired,
    ];
    expect(checks.filter((sentence) => screen.queryByText(sentence) === null)).toEqual([]);
    expect(document.activeElement).toBe(field(p.form.file));

    complete();
    type(p.form.photographer, OTHER.userId);
    expect(checks.filter((sentence) => screen.queryByText(sentence) !== null)).toEqual([]);

    const tooLarge = Object.defineProperty(fileNamed("lon.jpg"), "size", { value: MAX_PHOTO_BYTES + 1 });
    const refusedHere: [() => void, string][] = [
      [() => pick(tooLarge), p.form.fileTooLarge],
      [() => type(p.form.capturedOn, "2099-01-01"), p.refusals.capturedOn.IN_FUTURE],
      [() => type(p.form.capturedOn, "2020-01-01"), p.refusals.capturedOn.TOO_EARLY],
      [() => type(p.form.caption, "a".repeat(101)), p.form.captionTooLong],
      [() => fireEvent.click(statement(p.form.unitUnoccupied)), p.form.statementsRequired],
    ];
    for (const [change, sentence] of refusedHere) {
      change();
      send();
      await settle();
      expect(screen.queryByText(sentence), sentence).not.toBeNull();
    }
    expect([vi.mocked(sha256OfFile).mock.calls.length, vi.mocked(createListingPhoto).mock.calls.length]).toEqual([0, 0]);
  });

  it("photoUploadForm_progressThenReceived: the record holds every field, the picked file itself follows with its progress, and a received photo is told once", async () => {
    let finish: (answer: Answer) => void = () => undefined;
    let sending: PhotoContentInput | null = null;
    vi.mocked(uploadPhotoContent).mockImplementationOnce((input) => {
      sending = input;
      return new Promise((done) => (finish = done));
    });
    const { onReceived, onEnded } = await renderForm();
    complete();
    type(p.form.caption, "  Phòng khách ");
    send();
    await settle();

    expect(createListingPhoto).toHaveBeenCalledWith(LISTING_ID, 2, {
      uploadKey: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
      photographerId: CALLER.userId,
      capturedOn: TODAY,
      spaceLabel: "LIVING_ROOM",
      caption: "Phòng khách",
      takenAtUnit: true,
      unitUnoccupied: true,
      takenWhilePermitted: true,
      sizeBytes: 4,
      contentSha256: "ab".repeat(32),
    });
    const input = sending as PhotoContentInput | null;
    expect([input?.listingId, input?.photoId, input?.contentDigest, input?.file === FILE]).toEqual([LISTING_ID, PHOTO_ID, "sha-256=:q6urq6s=:", true]);
    expect(screen.queryByText("Uploading… 0%")).not.toBeNull();
    act(() => input?.onProgress?.(1, 4));
    expect(screen.queryByText("Uploading… 25%")).not.toBeNull();
    expect([field(p.form.caption).disabled, (screen.getByRole("button", { name: p.form.submit }) as HTMLButtonElement).disabled]).toEqual([true, true]);
    fireEvent.submit(field(p.form.caption).form as HTMLFormElement);
    expect(onReceived).not.toHaveBeenCalled();

    finish(RECEIVED);
    await settle();
    expect(onReceived).toHaveBeenCalledTimes(1);
    expect(onEnded).not.toHaveBeenCalled();
    expect(createListingPhoto).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^Uploading/)).toBeNull();
  });

  it("photoUploadForm_refusal_sentencePerCode: a refused record reads its sentences, which take the focus, sends no file, keeps the values and tells the section the upload ended", async () => {
    const refusals: [Answer, string[]][] = [
      [refused(409, "PHOTO_PERMISSION_OFF"), [p.refusals.PHOTO_PERMISSION_OFF]],
      [refused(409, "EXTERIOR_PERMISSION_OFF"), [p.refusals.EXTERIOR_PERMISSION_OFF]],
      [refused(409, "PHOTO_LIMIT_REACHED"), [p.refusals.PHOTO_LIMIT_REACHED]],
      [refused(409, "MEDIA_UPLOAD_DISABLED"), [p.refusals.MEDIA_UPLOAD_DISABLED]],
      [refused(422, "PHOTO_DETAILS_REFUSED", ["capturedOn.TOO_EARLY", "caption.LINK"]), [p.refusals.capturedOn.TOO_EARLY, p.refusals.caption.LINK]],
      [refused(429, "RATE_LIMITED", ["records"]), [BUSY]],
    ];
    const { onReceived, onEnded } = await renderForm();
    complete();
    for (const [index, [answer, sentences]] of refusals.entries()) {
      vi.mocked(createListingPhoto).mockResolvedValueOnce(answer);
      send();
      await settle();
      const alert = screen.getByRole("alert");
      expect(within(alert).getAllByText(/./, { selector: "p, li" }).map((line) => line.textContent)).toEqual(sentences);
      expect(document.activeElement?.contains(alert)).toBe(true);
      expect(onEnded).toHaveBeenCalledTimes(index + 1);
    }
    expect(screen.queryByText("the server's own words")).toBeNull();
    expect(uploadPhotoContent).not.toHaveBeenCalled();
    expect(onReceived).not.toHaveBeenCalled();
    expect([select(p.form.spaceLabel).value, field(p.form.capturedOn).value, statement(p.form.takenAtUnit).checked]).toEqual(["LIVING_ROOM", TODAY, true]);
  });

  it.each([
    { code: "PHOTO_SAME_AS_SURVEY", step: "create", sentence: "This file is a survey photo. Survey photos cannot be used in a listing." },
    { code: "PHOTO_SAME_AS_SURVEY", step: "content", sentence: "This file is a survey photo. Survey photos cannot be used in a listing." },
    { code: "PHOTO_SAME_AS_OTHER_PROPERTY", step: "create", sentence: "This file was already added to a listing of another property." },
    { code: "PHOTO_SAME_AS_OTHER_PROPERTY", step: "content", sentence: "This file was already added to a listing of another property." },
  ])(
    "photoUploadForm_duplicateFile_sentenceValuesKeptNewKeyForNextFile: $code from the $step: the sentence, every other value kept, and another file goes out under a new key (listing-publish E06-S12, S12-AC-1, S12-AC-2)",
    async ({ code, step, sentence }) => {
      const answer = refused(409, code);
      if (step === "create") vi.mocked(createListingPhoto).mockResolvedValueOnce(answer);
      else vi.mocked(uploadPhotoContent).mockResolvedValueOnce(answer);
      const { onReceived, onEnded } = await renderForm();
      complete();
      type(p.form.caption, "Phòng khách");
      send();
      await settle();
      expect(screen.getByRole("alert").textContent).toBe(sentence);
      expect(uploadPhotoContent).toHaveBeenCalledTimes(step === "create" ? 0 : 1);
      expect([onEnded.mock.calls.length, onReceived.mock.calls.length]).toEqual([1, 0]);
      const kept = () => [
        select(p.form.photographer).value,
        field(p.form.capturedOn).value,
        select(p.form.spaceLabel).value,
        field(p.form.caption).value,
        ...[p.form.takenAtUnit, p.form.unitUnoccupied, p.form.takenWhilePermitted].map((label) => statement(label).checked),
      ];
      expect(kept()).toEqual([CALLER.userId, TODAY, "LIVING_ROOM", "Phòng khách", true, true, true]);

      const other = fileNamed("phong-khach-2.jpg");
      pick(other);
      send();
      await settle();
      expect(kept()).toEqual([CALLER.userId, TODAY, "LIVING_ROOM", "Phòng khách", true, true, true]);
      const [first, second] = bodies();
      expect(second.uploadKey).not.toBe(first.uploadKey);
      expect(vi.mocked(uploadPhotoContent).mock.lastCall?.[0].file).toBe(other);
      expect(onReceived).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { status: 503, code: "MEDIA_INTAKE_PAUSED", sentence: "Photo upload is paused. Reload this page later." },
    {
      status: 409,
      code: "ADVERTISING_RIGHT_OFF",
      sentence: "This unit may not be advertised now, so no photo can be added. Check the brokerage agreement.",
    },
    { status: 409, code: "PHOTO_NOT_REUSABLE", sentence: "This photo was not accepted earlier and cannot be used again. Choose another photo." },
  ])(
    "photoUploadForm_newRefusals_sentenceValuesAndKeyKept: $code of the record and of the file: its sentence, every value kept, and the next send repeats the same photo under the same key (listing-publish E06-S13, S13-AC-5, AC-13, AC-16)",
    async ({ status, code, sentence }) => {
      vi.mocked(createListingPhoto).mockResolvedValueOnce(refused(status, code));
      vi.mocked(uploadPhotoContent).mockResolvedValueOnce(refused(status, code));
      const { onReceived, onEnded } = await renderForm();
      complete();
      type(p.form.caption, "Phòng khách");
      // The first send is refused at its record, the second at its file, the third arrives.
      for (const ended of [1, 2]) {
        send();
        await settle();
        expect(screen.getByRole("alert").textContent).toBe(sentence);
        expect([onEnded.mock.calls.length, onReceived.mock.calls.length]).toEqual([ended, 0]);
        expect([
          select(p.form.photographer).value,
          field(p.form.capturedOn).value,
          select(p.form.spaceLabel).value,
          field(p.form.caption).value,
          ...[p.form.takenAtUnit, p.form.unitUnoccupied, p.form.takenWhilePermitted].map((label) => statement(label).checked),
        ]).toEqual([CALLER.userId, TODAY, "LIVING_ROOM", "Phòng khách", true, true, true]);
      }
      send();
      await settle();
      expect(onReceived).toHaveBeenCalledTimes(1);
      const [first, ...later] = bodies();
      expect(later).toEqual([first, first]);
    },
  );

  it("photoUploadForm_unreadableFile_sentenceNothingSent: a file the browser can no longer read ends before the record; nothing was sent, so the section is not told", async () => {
    vi.mocked(sha256OfFile).mockRejectedValueOnce(new DOMException("gone", "NotReadableError"));
    const { onEnded } = await renderForm();
    complete();
    send();
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(FAILED);
    expect(createListingPhoto).not.toHaveBeenCalled();
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("photoUploadForm_failedPutThenSend_sameKeyAndValues: after an unanswered file the form keeps everything, and the next send repeats the same record and file", async () => {
    vi.mocked(uploadPhotoContent).mockResolvedValueOnce(NETWORK);
    const { onReceived, onEnded } = await renderForm();
    complete();
    type(p.form.caption, "Phòng khách");
    send();
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(UNKNOWN);
    expect([onEnded.mock.calls.length, onReceived.mock.calls.length]).toEqual([1, 0]);
    expect([field(p.form.caption).value, select(p.form.photographer).value, statement(p.form.unitUnoccupied).checked]).toEqual([
      "Phòng khách",
      CALLER.userId,
      true,
    ]);

    send();
    await settle();
    expect(bodies()).toHaveLength(2);
    expect(bodies()[1]).toEqual(bodies()[0]);
    expect(vi.mocked(uploadPhotoContent).mock.calls.map(([input]) => input.file === FILE)).toEqual([true, true]);
    expect([onEnded.mock.calls.length, onReceived.mock.calls.length]).toEqual([1, 1]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("photoUploadForm_valueOrFileChanged_newKey: a changed field or another file makes another photo, so the next send takes a new key", async () => {
    vi.mocked(uploadPhotoContent).mockResolvedValue(NETWORK);
    await renderForm();
    complete();
    send();
    await settle();
    const changes: (() => void)[] = [
      () => pick(fileNamed("bep.jpg")),
      () => type(p.form.photographer, OTHER.userId),
      () => type(p.form.capturedOn, captureWindow().earliest),
      () => type(p.form.spaceLabel, "KITCHEN"),
      () => type(p.form.caption, "Bếp"),
    ];
    for (const change of changes) {
      change();
      send();
      await settle();
    }
    const keys = bodies().map((body) => body.uploadKey);
    expect(keys).toHaveLength(changes.length + 1);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("photoUploadForm_expiredOrReusedKey_newKeyNextSend: a key that can never succeed again and the key of a received photo are dropped; another refusal keeps it", async () => {
    await renderForm();
    complete();
    // One send per row: its answers, and whether the send after it takes a new key.
    const rows: [Answer, Answer | null, boolean][] = [
      [CREATED, refused(409, "MEDIA_UPLOAD_EXPIRED"), true],
      [refused(409, "IDEMPOTENCY_KEY_REUSED"), null, true],
      [refused(409, "PHOTO_LIMIT_REACHED"), null, false],
      [CREATED, refused(503, "MEDIA_SERVER_BUSY"), false],
      [CREATED, RECEIVED, true],
    ];
    for (const [create, put] of rows) {
      vi.mocked(createListingPhoto).mockResolvedValueOnce(create);
      if (put !== null) vi.mocked(uploadPhotoContent).mockResolvedValueOnce(put);
      send();
      await settle();
    }
    send();
    await settle();
    const keys = bodies().map((body) => body.uploadKey);
    expect(rows.map((_row, index) => keys[index + 1] !== keys[index])).toEqual(rows.map(([, , renewed]) => renewed));
  });

  it("photoUploadForm_cancel_closesNothingSent: Cancel hands back to the section and sends nothing", async () => {
    const { onCancel } = await renderForm();
    complete();
    fireEvent.click(screen.getByRole("button", { name: p.form.cancel }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(createListingPhoto).not.toHaveBeenCalled();
  });
});
