import { describe, expect, it } from "vitest";

import type { BearerUploadInput, BearerUploadResult } from "@/features/auth/client";

import { createPhotoTransport, PHOTO_STALL_MS } from "./photo-upload-transport";

// The XMLHttpRequest itself, the token, the 401 rule, the origin check and the stall are the auth client's
// (`uploadWithBearer`, tested in api-client.test.ts); here: what a listing photo's upload asks of it.

const RECEIVED: BearerUploadResult = { ok: true, status: 202, replayed: false, data: { photoId: "P1", status: "RECEIVED" } };

function setup(answer: BearerUploadResult = RECEIVED, whileSending: (input: BearerUploadInput) => void = () => undefined) {
  const sent: BearerUploadInput[] = [];
  const upload = createPhotoTransport({
    uploadWithBearer: async (input) => {
      sent.push(input);
      whileSending(input);
      return answer;
    },
  });
  return { sent, upload };
}

const FILE = new File([new Uint8Array([1, 2, 3, 4])], "phong-khach.jpg", { type: "image/jpeg" });
const DIGEST = "sha-256=:n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg=:";

describe("photo upload transport (listing-publish E06-S11, spec sections 4.3 and 6)", () => {
  it("uploadPhotoContent_request_typeDigestAndPickedFile: the photo's content path, exactly Content-Type and Content-Digest, and the picked file itself as the body", async () => {
    const { sent, upload } = setup();
    expect(await upload({ listingId: "L1", photoId: "P1", file: FILE, contentDigest: DIGEST })).toBe(RECEIVED);
    expect(sent).toHaveLength(1);
    expect(sent[0].path).toBe("/api/v1/staff/listings/L1/photos/P1/content");
    // No Content-Length: a page may not set it, the browser writes it from the body, which must be the file as picked.
    expect(sent[0].headers).toStrictEqual({ "Content-Type": "application/octet-stream", "Content-Digest": DIGEST });
    expect(sent[0].body).toBe(FILE);
    expect([sent[0].stallMs, PHOTO_STALL_MS]).toEqual([60_000, 60_000]);

    await upload({ listingId: "../L1", photoId: "P1?x=1", file: FILE, contentDigest: DIGEST });
    expect(sent[1].path).toBe("/api/v1/staff/listings/..%2FL1/photos/P1%3Fx%3D1/content");
  });

  it("uploadPhotoContent_progress_reported: the bytes sent so far reach the caller while the file goes", async () => {
    const seen: [number, number][] = [];
    const { upload } = setup(RECEIVED, (input) => {
      input.onProgress?.(1, 4);
      input.onProgress?.(4, 4);
    });
    await upload({
      listingId: "L1",
      photoId: "P1",
      file: FILE,
      contentDigest: DIGEST,
      onProgress: (bytes, total) => seen.push([bytes, total]),
    });
    expect(seen).toEqual([
      [1, 4],
      [4, 4],
    ]);
  });

  it("uploadPhotoContent_errorAnswer_codeAndRetryAfter: a refusal keeps its code, its fields and Retry-After; no answer stays a network failure", async () => {
    for (const answer of [
      { ok: false, kind: "http", status: 429, code: "RATE_LIMITED", fieldErrors: [{ field: "bodies", message: "x" }], retryAfterSeconds: 5 },
      { ok: false, kind: "http", status: 503, code: "MEDIA_SERVER_BUSY", fieldErrors: [], retryAfterSeconds: 10 },
      { ok: false, kind: "network" },
      { ok: false, kind: "signed-out" },
    ] as const satisfies readonly BearerUploadResult[]) {
      const { upload } = setup(answer);
      expect(await upload({ listingId: "L1", photoId: "P1", file: FILE, contentDigest: DIGEST })).toBe(answer);
    }
  });
});
