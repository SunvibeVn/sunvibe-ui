import { todayInVietnam } from "@/lib/format/vietnam-time";

import { normalizedNote } from "../schemas/freshness-record.schema";
import type { PhotoUploadInput } from "../schemas/photo-upload.schema";
import type { ListingPhotoCreateRequest } from "../types";

// The photo form without JSX (listing-publish E06-S11, US-3 AC-1, AC-2, BR-5, spec section 6): its values, the checks
// made before a request, the request, the upload key and the hash of the file. The server stays the judge of all of it.

export type SpaceLabel = ListingPhotoCreateRequest["spaceLabel"];

/** The three statements of the caller about a photo (US-3 AC-2): each must be ticked. */
export type PhotoStatement = "takenAtUnit" | "unitUnoccupied" | "takenWhilePermitted";

/** The form's values: the picked file, the photographer's user id, the day, the space and the caption as typed. */
export type PhotoFormValues = {
  file: File | null;
  photographerId: string;
  capturedOn: string;
  spaceLabel: SpaceLabel | "";
  caption: string;
} & Record<PhotoStatement, boolean>;

export const EMPTY_PHOTO_FORM: PhotoFormValues = {
  file: null,
  photographerId: "",
  capturedOn: "",
  spaceLabel: "",
  caption: "",
  takenAtUnit: false,
  unitUnoccupied: false,
  takenWhilePermitted: false,
};

/** What a check found; the sentence of each is in `photo-text.ts`. */
export type PhotoProblem =
  | "fileRequired"
  | "fileTooLarge"
  | "photographerRequired"
  | "capturedOnRequired"
  | "capturedOnTooEarly"
  | "capturedOnInFuture"
  | "spaceRequired"
  | "captionTooLong"
  | "captionLines"
  | "captionCharacters"
  | "statementsRequired";

/** 20 MiB, the bound of the record's `sizeBytes` and of the content upload. */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
/** The caption's bound in code points of its stored form (BR-2). */
const CAPTION_MAX_CODE_POINTS = 100;
/** A photo may be taken at most this many days before the upload (BR-5). */
const CAPTURE_WINDOW_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

export function fileProblem(file: File | null): PhotoProblem | null {
  if (file === null || file.size === 0) return "fileRequired";
  return file.size > MAX_PHOTO_BYTES ? "fileTooLarge" : null;
}

/** The UTC time of a real calendar date `yyyy-MM-dd` (no 2026-13-01), or null. */
function calendarTime(value: string): number | null {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

/** The days a photo sent now may carry, by the calendar of Vietnam: today and the 60 days before it. */
export function captureWindow(now: Date = new Date()): { earliest: string; latest: string } {
  const latest = todayInVietnam(now);
  const earliest = new Date(Date.parse(`${latest}T00:00:00Z`) - CAPTURE_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  return { earliest, latest };
}

export function capturedOnProblem(capturedOn: string, now: Date = new Date()): PhotoProblem | null {
  if (calendarTime(capturedOn) === null) return "capturedOnRequired";
  const { earliest, latest } = captureWindow(now);
  if (capturedOn > latest) return "capturedOnInFuture";
  return capturedOn < earliest ? "capturedOnTooEarly" : null;
}

/** The caption as the server stores it, in the form of every text of a revision: NFC, trimmed; a blank one is none. */
export const normalizedCaption = (caption: string): string | null => normalizedNote(caption);

/** A line break of any kind: the caption is one line. */
const LINE_BREAK = /[\n\v\f\x85\p{Zl}\p{Zp}]/u;
/** What a reader does not see and a caption may not hold: a control or a format character (SV-389 item 1). */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;

export function captionProblem(caption: string): PhotoProblem | null {
  const stored = normalizedCaption(caption) ?? "";
  if (LINE_BREAK.test(stored)) return "captionLines";
  if (CONTROL_OR_FORMAT.test(stored)) return "captionCharacters";
  return [...stored].length > CAPTION_MAX_CODE_POINTS ? "captionTooLong" : null;
}

export function statementProblem(ticked: boolean): PhotoProblem | null {
  return ticked ? null : "statementsRequired";
}

/** The record of a photo, sent before its bytes: built after the checks pass, from the checked values. */
export function photoBody(input: PhotoUploadInput, uploadKey: string, contentSha256: string): ListingPhotoCreateRequest {
  return {
    uploadKey,
    photographerId: input.photographerId,
    capturedOn: input.capturedOn,
    spaceLabel: input.spaceLabel,
    caption: input.caption,
    takenAtUnit: input.takenAtUnit,
    unitUnoccupied: input.unitUnoccupied,
    takenWhilePermitted: input.takenWhilePermitted,
    sizeBytes: input.file.size,
    contentSha256,
  };
}

// Copied from the survey checklist's client ids and the survey photos' hash (E06S11-D15): a feature never imports from
// a feature it does not stand on.

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A ULID for one photo: 48 bits of milliseconds, then 80 random bits, in upper-case Crockford base32. */
export function newUploadKey(now: number = Date.now()): string {
  let time = "";
  let rest = Math.floor(now);
  for (let index = 0; index < 10; index += 1) {
    time = CROCKFORD[rest % 32] + time;
    rest = Math.floor(rest / 32);
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let random = "";
  for (const byte of bytes) random += CROCKFORD[byte % 32];
  return time + random;
}

/** A file's SHA-256: hex for the record's `contentSha256`, base64 for the upload's `Content-Digest`. */
export type ContentHash = { hex: string; base64: string };

type HashOptions = {
  /** WebCrypto to use; null takes the WASM path. */
  subtle?: SubtleCrypto | null;
  /** How much of the file the WASM path reads at a time. */
  chunkBytes?: number;
};

const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** WebCrypto, or null on a plain-HTTP origin (the LAN set-up), where the browser has none. */
function defaultSubtle(): SubtleCrypto | null {
  return typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle ? globalThis.crypto.subtle : null;
}

async function wasmDigest(file: Blob, chunkBytes: number): Promise<Uint8Array> {
  // Loaded only when needed: a secure context never downloads the WASM module.
  const { createSHA256 } = await import("hash-wasm");
  const hasher = await createSHA256();
  hasher.init();
  for (let offset = 0; offset < file.size; offset += chunkBytes) {
    hasher.update(new Uint8Array(await file.slice(offset, offset + chunkBytes).arrayBuffer()));
  }
  return hasher.digest("binary");
}

/** Hashes the bytes of the file; the same digest with WebCrypto and without. Rejects when the file cannot be read. */
export async function sha256OfFile(file: Blob, options: HashOptions = {}): Promise<ContentHash> {
  const subtle = options.subtle === undefined ? defaultSubtle() : options.subtle;
  const digest =
    subtle !== null
      ? new Uint8Array(await subtle.digest("SHA-256", await file.arrayBuffer()))
      : await wasmDigest(file, options.chunkBytes ?? DEFAULT_CHUNK_BYTES);
  return { hex: toHex(digest), base64: toBase64(digest) };
}

/** The `Content-Digest` header value of a base64 SHA-256 (RFC 9530). */
export function contentDigestHeader(base64: string): string {
  return `sha-256=:${base64}:`;
}
