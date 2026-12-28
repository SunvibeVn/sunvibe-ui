import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { ListingPhotoItem } from "../types";

import type { PhotoProblem } from "./photo-form";
import type { PhotoAnswer } from "./photo-text";
import {
  PHOTO_STATEMENTS,
  photoNoteKey,
  photoProblemKey,
  photoRefusalKeys,
  photoStatusKey,
  SPACE_LABELS,
  spaceLabelKey,
  statementKey,
} from "./photo-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

const http = (status: number, code: string, fields: string[] = []): PhotoAnswer => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "the server's own words" })),
});
const sentences = (answer: PhotoAnswer) => photoRefusalKeys(answer).map((key) => t(key));

describe("photo texts (listing-publish E06-S11, spec section 6, E06S11-D17, E06S11-P7)", () => {
  it("photoText_everyRefusalCode_itsSentence: each photo code reads its sentence; another code reads the sentence every command of the page reads", () => {
    const refusals: [PhotoAnswer, string][] = [
      [http(409, "PHOTO_PERMISSION_OFF"), "The unit's photo permission is off. Update the agreement's photo consent first."],
      [http(409, "EXTERIOR_PERMISSION_OFF"), "The agreement does not allow exterior photos."],
      [http(409, "PHOTO_LIMIT_REACHED"), "This revision already has 20 photos."],
      [http(409, "MEDIA_UPLOAD_DISABLED"), "Photo uploads are not available yet."],
      [http(409, "MEDIA_UPLOAD_EXPIRED"), "The upload took too long. Add the photo again."],
      [http(409, "PHOTO_SAME_AS_SURVEY"), "This file is a survey photo. Survey photos cannot be used in a listing."],
      [http(409, "PHOTO_SAME_AS_OTHER_PROPERTY"), "This file was already added to a listing of another property."],
      [http(400, "VALIDATION_FAILED", ["caption"]), "This could not be saved. Reload the page and try again."],
      [http(403, "FORBIDDEN"), "Only the Sale in charge of this listing can change it."],
      [http(404, "NOT_FOUND"), "This listing or revision is no longer available to you."],
      [http(409, "LISTING_ARCHIVED"), "This listing is archived."],
      [http(409, "CONCURRENT_MODIFICATION"), "Someone changed this listing. It has been reloaded."],
      [http(409, "REVISION_NOT_DRAFT"), "This revision is no longer a draft."],
      [http(409, "MEDIA_UPLOAD_IN_PROGRESS"), "Something went wrong. Try again."],
      [http(429, "RATE_LIMITED", ["records"]), "The server could not take this request just now. Wait a moment, then try again."],
      [http(503, "MEDIA_SERVER_BUSY"), "The server could not take this request just now. Wait a moment, then try again."],
      [http(500, "INTERNAL_ERROR"), "We could not tell whether the change was saved. Check the page before you try again."],
      [{ ok: false, kind: "network" }, "We could not tell whether the change was saved. Check the page before you try again."],
    ];
    expect(refusals.map(([answer]) => sentences(answer))).toEqual(refusals.map(([, sentence]) => [sentence]));
    // The session screens answer a session that ended or cannot be reached.
    expect([sentences({ ok: false, kind: "signed-out" }), sentences({ ok: false, kind: "unavailable" })]).toEqual([[], []]);
  });

  it("photoText_newRefusals_theirSentences: the paused intake, the unit that may not be advertised, a photo that may not be used again and a list that changed each read their own sentence (listing-publish E06-S13, spec section 6, S13-AC-2, AC-5, AC-13, AC-16)", () => {
    const refusals: [PhotoAnswer, string][] = [
      [http(503, "MEDIA_INTAKE_PAUSED"), "Photo upload is paused. Reload this page later."],
      [http(409, "ADVERTISING_RIGHT_OFF"), "This unit may not be advertised now, so no photo can be added. Check the brokerage agreement."],
      [http(409, "PHOTO_NOT_REUSABLE"), "This photo was not accepted earlier and cannot be used again. Choose another photo."],
      [http(409, "PHOTO_LIST_CHANGED"), "The photos changed meanwhile. Check the list and set the cover and order again."],
    ];
    expect(refusals.map(([answer]) => sentences(answer))).toEqual(refusals.map(([, sentence]) => [sentence]));
  });

  it("photoText_detailsEntries_fieldSentence: each entry of refused details reads its own sentence, in the server's order; one this page does not know is not dropped", () => {
    expect(sentences(http(422, "PHOTO_DETAILS_REFUSED", ["capturedOn.IN_FUTURE", "photographerId.NOT_ACTIVE_STAFF"]))).toEqual([
      "The capture date is in the future.",
      "Choose a Sunvibe staff member as photographer.",
    ]);
    expect(
      sentences(
        http(422, "PHOTO_DETAILS_REFUSED", [
          "capturedOn.TOO_EARLY",
          "caption.PHONE_NUMBER",
          "caption.EMAIL",
          "caption.LINK",
          "caption.SOCIAL_HANDLE",
          "caption.FORBIDDEN_WORD",
        ]),
      ),
    ).toEqual([
      "The photo was taken more than 60 days ago.",
      "The caption holds what reads as a phone number.",
      "The caption holds an e-mail address.",
      "The caption holds a link or a web address.",
      "The caption holds a social network or chat account.",
      "The caption holds a claim a listing may not make.",
    ]);
    for (const fields of [[], ["caption.SOMETHING_NEW"], ["toString"], ["caption.X", "caption.Y"]]) {
      expect(sentences(http(422, "PHOTO_DETAILS_REFUSED", fields))).toEqual(["Something went wrong. Try again."]);
    }
  });

  it("photoText_unknownLabelOrStatus_unknownText: a code this page does not know reads a neutral text, never the code", () => {
    for (const code of ["GARAGE", "toString", ""]) {
      expect([t(spaceLabelKey(code)), t(photoStatusKey(code))]).toEqual(["Unknown space", "Unknown status"]);
    }
  });

  it("photoText_everyKey_inEnJson: the eight spaces, the five statuses, the three statements and every check of the form have their English text", () => {
    expect(SPACE_LABELS.map((code) => t(spaceLabelKey(code)))).toEqual([
      "Living room",
      "Bedroom",
      "Kitchen",
      "Bathroom",
      "Balcony",
      "Common area",
      "Exterior",
      "Other space",
    ]);
    expect(["AWAITING_CONTENT", "RECEIVED", "READY", "REJECTED", "FAILED"].map((code) => t(photoStatusKey(code)))).toEqual([
      "Waiting for the file",
      "Received",
      "Ready",
      "Not accepted",
      "Not processed",
    ]);
    expect(PHOTO_STATEMENTS.map((statement) => t(statementKey(statement)))).toEqual([
      "The photo was taken at this unit.",
      "The unit was empty when the photo was taken.",
      "The photo was taken while the photo permission was on.",
    ]);
    const problems: Record<PhotoProblem, string> = {
      fileRequired: "Choose a photo file.",
      fileTooLarge: "The file is larger than 20 MB.",
      photographerRequired: "Choose a Sunvibe staff member as photographer.",
      capturedOnRequired: "Enter the capture date.",
      capturedOnTooEarly: "The photo was taken more than 60 days ago.",
      capturedOnInFuture: "The capture date is in the future.",
      spaceRequired: "Choose the space the photo shows.",
      captionTooLong: "The caption is longer than 100 characters.",
      captionLines: "The caption must be one line.",
      captionCharacters: "The caption holds a character that cannot be used.",
      statementsRequired: "Tick all three statements.",
    };
    expect(Object.keys(problems).map((problem) => t(photoProblemKey(problem)))).toEqual(Object.values(problems));
    expect(t(photoProblemKey("somethingNew"))).toBe("Something went wrong. Try again.");
  });
});

describe("photo states, reasons and duplicate refusals (listing-publish E06-S12, spec section 6, S12-AC-1, AC-2, AC-17)", () => {
  type Reason = NonNullable<ListingPhotoItem["rejectionReason"]>;
  /** The sentence of each reason; `Record` over the contract's union, so a reason without a sentence fails typecheck. */
  const REASONS: Record<Reason, string> = {
    UNSUPPORTED_FORMAT: "This file type is not supported. Use JPEG, PNG, WebP or HEIC.",
    UNREADABLE: "The file could not be read as a photo.",
    ANIMATED: "Turn off Motion or Live Photo, or export a still image, then upload it again.",
    MOTION_PHOTO: "Turn off Motion or Live Photo, or export a still image, then upload it again.",
    COMPOSITE_FILE: "This file contains more than a photo.",
    TOO_MANY_PIXELS: "Use the camera's normal resolution, not a 200 MP mode.",
    MALWARE_DETECTED: "The file did not pass the security check.",
    SCAN_LIMIT_EXCEEDED: "The file is too complex to check. Export it again as a plain photo.",
  };
  const NOT_ACCEPTED = "The file was not accepted.";
  const photo = (patch: { status: string; rejectionReason?: string | null; processingDelayed?: boolean }) =>
    ({
      photoId: "01JP000000000000000000000A",
      rejectionReason: null,
      processingDelayed: false,
      spaceLabel: "LIVING_ROOM",
      caption: null,
      capturedOn: "2026-12-21",
      photographerId: "01JS000000000000000000000S",
      photographerName: null,
      addedAt: "2026-12-21T03:00:00Z",
      uploadDeadline: null,
      sizeBytes: 4,
      cover: false,
      ...patch,
    }) as ListingPhotoItem;
  const note = (patch: Parameters<typeof photo>[0]) => {
    const key = photoNoteKey(photo(patch));
    return key === null ? null : t(key);
  };

  it("photoText_eachStatus_itsText: each of the five statuses reads its own word, and one this page does not know a neutral one", () => {
    const statuses: Record<ListingPhotoItem["status"], string> = {
      AWAITING_CONTENT: "Waiting for the file",
      RECEIVED: "Received",
      READY: "Ready",
      REJECTED: "Not accepted",
      FAILED: "Not processed",
    };
    expect(Object.keys(statuses).map((code) => t(photoStatusKey(code)))).toEqual(Object.values(statuses));
    expect(t(photoStatusKey("ARCHIVED"))).toBe("Unknown status");
  });

  it("photoNoteKey_eachState_itsSentence: a photo being checked says so, or that it takes longer; a refused one its reason; a failed one the way out; the others nothing", () => {
    expect(note({ status: "RECEIVED" })).toBe("The file is being checked.");
    expect(note({ status: "RECEIVED", processingDelayed: true })).toBe("The check takes longer than usual. It goes on by itself.");
    expect(Object.keys(REASONS).map((rejectionReason) => note({ status: "REJECTED", rejectionReason }))).toEqual(Object.values(REASONS));
    // A reason that is missing or that this page does not know is said, and never shown as a code.
    for (const rejectionReason of [null, undefined, "", "NEW_REASON", "toString"]) {
      expect(note({ status: "REJECTED", rejectionReason }), String(rejectionReason)).toBe(NOT_ACCEPTED);
    }
    expect(note({ status: "FAILED" })).toBe("The photo could not be processed. Remove it and add the photo again.");
    expect(["READY", "AWAITING_CONTENT", "ARCHIVED"].map((status) => note({ status }))).toEqual([null, null, null]);
  });

  it("photoText_duplicateRefusals_theirSentences: a file of the survey and a file of another property's listing each read their own sentence", () => {
    expect(sentences(http(409, "PHOTO_SAME_AS_SURVEY"))).toEqual(["This file is a survey photo. Survey photos cannot be used in a listing."]);
    expect(sentences(http(409, "PHOTO_SAME_AS_OTHER_PROPERTY"))).toEqual(["This file was already added to a listing of another property."]);
  });

  it("photoText_captionCharacters_itsSentence: a caption with a character that cannot be stored says so under its field", () => {
    expect(t(photoProblemKey("captionCharacters"))).toBe("The caption holds a character that cannot be used.");
  });

  it("photoText_everyNewKey_inEnJson: the notes and the reasons are the spec's texts, and staff read a reason in the words of the survey photos", () => {
    const photos = en.ListingPublish.photos as unknown as Record<string, unknown>;
    expect(photos.notes).toEqual({
      checking: "The file is being checked.",
      delayed: "The check takes longer than usual. It goes on by itself.",
      failed: "The photo could not be processed. Remove it and add the photo again.",
    });
    expect(photos.rejections).toEqual({ ...REASONS, unknown: NOT_ACCEPTED });
    expect(en.OwnerLeads.checklist.media.reasons).toMatchObject(REASONS);
  });
});
