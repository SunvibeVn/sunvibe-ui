import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { PhotoProblem } from "./photo-form";
import type { PhotoAnswer } from "./photo-text";
import {
  PHOTO_STATEMENTS,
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
      [http(400, "VALIDATION_FAILED", ["caption"]), "This could not be saved. Reload the page and try again."],
      [http(403, "FORBIDDEN"), "Only the Sale in charge of this listing can change it."],
      [http(404, "NOT_FOUND"), "This listing or revision is no longer available to you."],
      [http(409, "LISTING_ARCHIVED"), "This listing is archived."],
      [http(409, "CONCURRENT_MODIFICATION"), "Someone changed this listing. It has been reloaded."],
      [http(409, "REVISION_NOT_DRAFT"), "This revision is no longer a draft."],
      [http(409, "MEDIA_UPLOAD_IN_PROGRESS"), "Something went wrong. Try again."],
      [http(429, "RATE_LIMITED", ["records"]), "Something went wrong. Try again."],
      [http(503, "MEDIA_SERVER_BUSY"), "Something went wrong. Try again."],
      [{ ok: false, kind: "network" }, "Something went wrong. Try again."],
    ];
    expect(refusals.map(([answer]) => sentences(answer))).toEqual(refusals.map(([, sentence]) => [sentence]));
    // The session screens answer a session that ended or cannot be reached.
    expect([sentences({ ok: false, kind: "signed-out" }), sentences({ ok: false, kind: "unavailable" })]).toEqual([[], []]);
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

  it("photoText_everyKey_inEnJson: the eight spaces, the two statuses, the three statements and every check of the form have their English text", () => {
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
    expect(["AWAITING_CONTENT", "RECEIVED"].map((code) => t(photoStatusKey(code)))).toEqual(["Waiting for the file", "Received"]);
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
      statementsRequired: "Tick all three statements.",
    };
    expect(Object.keys(problems).map((problem) => t(photoProblemKey(problem)))).toEqual(Object.values(problems));
    expect(t(photoProblemKey("somethingNew"))).toBe("Something went wrong. Try again.");
  });
});
