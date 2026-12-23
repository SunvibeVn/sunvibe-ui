import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { ListingPhotoCreateRequest, ListingPhotoItem } from "../types";

import { photoBody } from "./photo-form";
import { type PhotoContent, uploadPhoto } from "./photo-upload-flow";

const FILE = new File([new Uint8Array([1, 2, 3, 4])], "phong-khach.jpg", { type: "image/jpeg" });
const KEY = "01J00000000000000000000001";
const HASH = { hex: "ab".repeat(32), base64: "q6urq6s=" };

const VALUES = {
  file: FILE,
  photographerId: "01JS000000000000000000000S",
  capturedOn: "2026-12-21",
  spaceLabel: "LIVING_ROOM",
  caption: null,
  takenAtUnit: true,
  unitUnoccupied: true,
  takenWhilePermitted: true,
} as const;

const item = (status: ListingPhotoItem["status"]): ListingPhotoItem => ({
  photoId: "01JP000000000000000000000P",
  status,
  rejectionReason: null,
  processingDelayed: false,
  spaceLabel: "LIVING_ROOM",
  caption: null,
  capturedOn: "2026-12-21",
  photographerId: VALUES.photographerId,
  photographerName: "Nguyễn Văn A",
  addedAt: "2026-12-21T03:00:00Z",
  uploadDeadline: status === "RECEIVED" ? null : "2026-12-21T04:00:00Z",
  sizeBytes: 4,
  cover: false,
});

type Answer = ApiResult<ListingPhotoItem>;
const answered = (httpStatus: number, status: ListingPhotoItem["status"] = "AWAITING_CONTENT"): Answer => ({
  ok: true,
  status: httpStatus,
  replayed: false,
  data: item(status),
});
const refused = (status: number, code: string): Answer => ({ ok: false, kind: "http", status, code, fieldErrors: [] });
const NETWORK: Answer = { ok: false, kind: "network" };

/** Runs the flow over queued answers; `steps` records what ran, in order. */
async function run(creates: Answer[], puts: Answer[]) {
  const steps: string[] = [];
  const bodies: ListingPhotoCreateRequest[] = [];
  const contents: PhotoContent[] = [];
  const outcome = await uploadPhoto(
    { values: VALUES, uploadKey: KEY },
    {
      hash: async (file) => {
        steps.push(file === FILE ? "hash" : "hash of another file");
        return HASH;
      },
      create: async (body) => {
        steps.push("create");
        bodies.push(body);
        return creates.shift() as Answer;
      },
      put: async (content) => {
        steps.push("put");
        contents.push(content);
        return puts.shift() as Answer;
      },
      readAgain: () => void steps.push("readAgain"),
    },
  );
  return { steps, bodies, contents, outcome };
}

describe("uploadPhoto (listing-publish E06-S11, spec section 6, E06S11-P17)", () => {
  it("photoUploadFlow_created_putThenReread: hash, create, the file under the created photo's id, then one read again", async () => {
    const { steps, bodies, contents, outcome } = await run([answered(201)], [answered(202, "RECEIVED")]);
    expect(steps).toEqual(["hash", "create", "put", "readAgain"]);
    expect(bodies).toEqual([photoBody(VALUES, KEY, HASH.hex)]);
    expect(contents).toStrictEqual([{ photoId: "01JP000000000000000000000P", file: FILE, contentDigest: "sha-256=:q6urq6s=:" }]);
    expect(contents[0].file).toBe(FILE);
    expect(outcome).toEqual({ kind: "received" });
  });

  it("photoUploadFlow_replay200_putFollows: a replay whose photo still waits for its file sends the file", async () => {
    const { steps, outcome } = await run([answered(200)], [answered(202, "RECEIVED")]);
    expect(steps).toEqual(["hash", "create", "put", "readAgain"]);
    expect(outcome).toEqual({ kind: "received" });
  });

  it("photoUploadFlow_replayReceived_receivedWithoutPut: a replay whose photo is already received ends as received; the file is not sent twice", async () => {
    const { steps, outcome } = await run([answered(200, "RECEIVED")], []);
    expect(steps).toEqual(["hash", "create", "readAgain"]);
    expect(outcome).toEqual({ kind: "received" });
  });

  it("photoUploadFlow_replayOfFinishedPhoto_nothingSent: a replay of a photo that is ready, refused or failed meanwhile sends no file and ends as received, so the list is read again (listing-publish E06-S12)", async () => {
    for (const status of ["READY", "REJECTED", "FAILED"] as const) {
      const { steps, outcome } = await run([answered(200, status)], [answered(202, "RECEIVED")]);
      expect(steps, status).toEqual(["hash", "create", "readAgain"]);
      expect(outcome, status).toEqual({ kind: "received" });
    }
  });

  it("photoUploadFlow_createNetworkFailure_oneRetrySameKey: a lost create answer is asked for once more with the same body; a second loss ends the upload", async () => {
    const recovered = await run([NETWORK, answered(200)], [answered(202, "RECEIVED")]);
    expect(recovered.steps).toEqual(["hash", "create", "create", "put", "readAgain"]);
    expect(recovered.bodies[1]).toEqual(recovered.bodies[0]);
    expect(recovered.bodies[1].uploadKey).toBe(KEY);
    expect(recovered.outcome).toEqual({ kind: "received" });

    const lost = await run([NETWORK, NETWORK], []);
    expect(lost.steps).toEqual(["hash", "create", "create"]);
    expect(lost.outcome).toEqual({ kind: "refused", step: "create", answer: NETWORK });
  });

  it("photoUploadFlow_refusal_endsWithCode: a refused create is not retried and sends no file; its answer comes back as it is", async () => {
    for (const answer of [
      refused(409, "PHOTO_PERMISSION_OFF"),
      refused(503, "MEDIA_STORE_UNAVAILABLE"),
      { ok: false, kind: "signed-out" } as const,
    ]) {
      const { steps, outcome } = await run([answer], []);
      expect(steps).toEqual(["hash", "create"]);
      expect(outcome).toEqual({ kind: "refused", step: "create", answer });
    }
  });

  it("photoUploadFlow_putRefused_noReread: a refused and an unanswered file end at the content step, sent once, without a read again", async () => {
    for (const answer of [refused(409, "MEDIA_UPLOAD_EXPIRED"), NETWORK]) {
      const { steps, outcome } = await run([answered(201)], [answer]);
      expect(steps).toEqual(["hash", "create", "put"]);
      expect(outcome).toEqual({ kind: "refused", step: "content", answer });
    }
  });
});
