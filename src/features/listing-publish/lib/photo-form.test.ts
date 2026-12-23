import { describe, expect, it } from "vitest";

import {
  capturedOnProblem,
  captionProblem,
  captureWindow,
  contentDigestHeader,
  fileProblem,
  MAX_PHOTO_BYTES,
  newUploadKey,
  photoBody,
  sha256OfFile,
  statementProblem,
} from "./photo-form";

const fileOf = (bytes: number) => new File([new Uint8Array(bytes)], "phong-khach.jpg", { type: "image/jpeg" });

describe("photo form checks (listing-publish E06-S11, spec section 6, S11-AC-3)", () => {
  it("photoForm_fileOverTwentyMib_refused: 20 MiB passes, one byte more does not; no file and an empty file ask for one", () => {
    expect(MAX_PHOTO_BYTES).toBe(20_971_520);
    expect([fileProblem(fileOf(1)), fileProblem(fileOf(MAX_PHOTO_BYTES)), fileProblem(fileOf(MAX_PHOTO_BYTES + 1))]).toEqual([
      null,
      null,
      "fileTooLarge",
    ]);
    expect([fileProblem(null), fileProblem(fileOf(0))]).toEqual(["fileRequired", "fileRequired"]);
  });

  it("photoForm_dateWindow_vietnamToday: today and 60 days before pass, by the calendar of Vietnam whatever the clock's zone", () => {
    // 00:30 on 21 December in Vietnam, still 20 December in UTC.
    const afterMidnight = new Date("2026-12-20T17:30:00Z");
    expect(["2026-12-21", "2026-12-22", "2026-10-22", "2026-10-21"].map((day) => capturedOnProblem(day, afterMidnight))).toEqual([
      null,
      "capturedOnInFuture",
      null,
      "capturedOnTooEarly",
    ]);
    // 23:59 on 20 December in Vietnam.
    const beforeMidnight = new Date("2026-12-20T16:59:00Z");
    expect(["2026-12-20", "2026-12-21", "2026-10-21", "2026-10-20"].map((day) => capturedOnProblem(day, beforeMidnight))).toEqual([
      null,
      "capturedOnInFuture",
      null,
      "capturedOnTooEarly",
    ]);
    expect(["", "21/12/2026", "2026-13-01", "2026-11-31"].map((day) => capturedOnProblem(day, afterMidnight))).toEqual(
      Array(4).fill("capturedOnRequired"),
    );
    expect(captureWindow(afterMidnight)).toEqual({ earliest: "2026-10-22", latest: "2026-12-21" });
  });

  it("photoForm_captionHundredCodePoints_acceptedHundredOneRefused: code points of the trimmed NFC text count, not UTF-16 units", () => {
    // A code point outside the BMP is two UTF-16 units; "e" with a combining acute accent is one code point in NFC.
    const sun = String.fromCodePoint(0x1f31e);
    const accented = `e${String.fromCodePoint(0x301)}`;
    expect([sun.repeat(100), accented.repeat(100), `  ${"a".repeat(100)}  `, "", "   "].map(captionProblem)).toEqual(Array(5).fill(null));
    expect([sun.repeat(101), accented.repeat(101), "a".repeat(101)].map(captionProblem)).toEqual(Array(3).fill("captionTooLong"));
  });

  it("photoForm_captionLineBreak_refused: a line break inside the caption is refused, one at its end is trimmed", () => {
    const separators = [0x0a, 0x0d, 0x0b, 0x0c, 0x85, 0x2028, 0x2029].map((code) => String.fromCodePoint(code));
    expect(separators.map((separator) => captionProblem(`Phòng${separator}khách`))).toEqual(separators.map(() => "captionLines"));
    expect(captionProblem("Phòng khách\n")).toBeNull();
  });

  it("captionProblem_controlOrFormatCharacter_captionCharacters: a control or format character inside the caption is refused, after the line check and before the length (listing-publish E06-S12, SV-389 item 1)", () => {
    // Tab, NUL, zero-width space, right-to-left override, byte order mark.
    const hidden = [0x09, 0x00, 0x200b, 0x202e, 0xfeff].map((code) => String.fromCodePoint(code));
    expect(hidden.map((character) => captionProblem(`Phòng${character}khách`))).toEqual(hidden.map(() => "captionCharacters"));

    // A line break keeps its own problem, beside one of them too.
    const lineBreaks = [0x0a, 0x0d, 0x0b, 0x0c, 0x85, 0x2028, 0x2029].map((code) => String.fromCodePoint(code));
    expect(lineBreaks.map((lineBreak) => captionProblem(`Phòng${hidden[2]}${lineBreak}khách`))).toEqual(lineBreaks.map(() => "captionLines"));

    // Too long and holding one of them: the character is named first.
    expect([captionProblem(`${"a".repeat(50)}${hidden[2]}${"a".repeat(50)}`), captionProblem("a".repeat(101))]).toEqual(["captionCharacters", "captionTooLong"]);

    // Vietnamese typed with combining marks, and an emoji of one code point, hold none.
    expect(["Phòng khách nhìn ra vườn".normalize("NFD"), `Bếp ${String.fromCodePoint(0x1f31e)}`].map(captionProblem)).toEqual([null, null]);
  });

  it("photoForm_statementUnticked_refused: only a ticked statement passes", () => {
    expect([statementProblem(true), statementProblem(false)]).toEqual([null, "statementsRequired"]);
  });

  it("photoForm_body_everyField: the request holds every field of the form, the key, the file's size and its hash, and nothing else", () => {
    const values = {
      file: fileOf(4),
      photographerId: "01JS000000000000000000000S",
      capturedOn: "2026-12-21",
      spaceLabel: "LIVING_ROOM",
      caption: "Phòng khách",
      takenAtUnit: true,
      unitUnoccupied: true,
      takenWhilePermitted: true,
    } as const;
    expect(photoBody(values, "01J00000000000000000000001", "ab".repeat(32))).toStrictEqual({
      uploadKey: "01J00000000000000000000001",
      photographerId: "01JS000000000000000000000S",
      capturedOn: "2026-12-21",
      spaceLabel: "LIVING_ROOM",
      caption: "Phòng khách",
      takenAtUnit: true,
      unitUnoccupied: true,
      takenWhilePermitted: true,
      sizeBytes: 4,
      contentSha256: "ab".repeat(32),
    });
    expect(photoBody({ ...values, caption: null }, "01J00000000000000000000001", "ab".repeat(32)).caption).toBeNull();
  });
});

describe("photo upload key and content hash (listing-publish E06-S11, E06S11-D15)", () => {
  it("newUploadKey_ulidUpperCrockford: 26 upper-case Crockford characters, the time first, never the same twice", () => {
    const first = newUploadKey();
    expect(first).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    expect(newUploadKey(1_469_918_176_385).startsWith("01ARYZ6S41")).toBe(true);
    expect(new Set(Array.from({ length: 50 }, () => newUploadKey(1))).size).toBe(50);
  });

  it("contentHash_webCryptoMissing_hashWasmFallback: both paths give the SHA-256 of the bytes, in hex and in base64", async () => {
    const abc = new Blob(["abc"]);
    const expected = {
      hex: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      base64: "ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=",
    };
    let webCryptoCalls = 0;
    const counting = {
      digest: (algorithm: AlgorithmIdentifier, data: BufferSource) => {
        webCryptoCalls += 1;
        return globalThis.crypto.subtle.digest(algorithm, data);
      },
    } as SubtleCrypto;
    expect(await sha256OfFile(abc, { subtle: counting })).toEqual(expected);
    expect(webCryptoCalls).toBe(1);
    // A plain-HTTP origin has no WebCrypto: the WASM hash reads the file in chunks.
    expect(await sha256OfFile(abc, { subtle: null, chunkBytes: 2 })).toEqual(expected);
    expect(webCryptoCalls).toBe(1);
    expect(contentDigestHeader(expected.base64)).toBe("sha-256=:ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=:");
  });
});
