import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The signed call that drops stored listing pages (listing-detail E07-S4 spec 4.3, E07S4-D11, E07S4-P9). The key pairs
// are made here at run time; no key is in this repository.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

import { revalidateTag } from "next/cache";

import { handleListingPageSignal } from "./listing-page-signal.server";

const ID = "LISTING_PAGE_SIGNAL_KEY_ID";
const PUBLIC = "LISTING_PAGE_SIGNAL_PUBLIC_KEY";
const ID_NEXT = "LISTING_PAGE_SIGNAL_KEY_ID_NEXT";
const PUBLIC_NEXT = "LISTING_PAGE_SIGNAL_PUBLIC_KEY_NEXT";

const first = generateKeyPairSync("ed25519");
const second = generateKeyPairSync("ed25519");
const spki = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("base64");

const NOW_SECONDS = 1_798_270_000;
const BODY = '{"tags":["listing-TD-7K3M-Q9TX","listing-sitemap"]}';
/** A correct body made longer with spaces after it, which JSON allows. */
const bodyOf = (bytes: number) => BODY.padEnd(bytes, " ");

type Call = {
  body?: string | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>;
  /** What is signed where it is not what is sent. */
  signedBody?: string | Uint8Array;
  signedTimestamp?: string;
  signWith?: KeyObject;
  keyIdOrNull?: string | null;
  timestampOrNull?: string | null;
  signatureOrNull?: string | null;
  headers?: Record<string, string>;
};

function signatureOf(body: string | Uint8Array, timestamp = String(NOW_SECONDS), key = first.privateKey): string {
  return sign(null, Buffer.concat([Buffer.from(`v1:${timestamp}:`), Buffer.from(body)]), key).toString("base64");
}

/** A correct call of the first key, but for what the case changes. */
function signal(call: Call = {}): Promise<Response> {
  const { body = BODY, keyIdOrNull = "key-0001", timestampOrNull = String(NOW_SECONDS), headers = {} } = call;
  const signedBody = call.signedBody ?? (body instanceof ReadableStream ? "" : body);
  const signature =
    call.signatureOrNull === undefined
      ? signatureOf(signedBody, call.signedTimestamp ?? timestampOrNull ?? "", call.signWith)
      : call.signatureOrNull;
  const sent = new Headers({ "Content-Type": "application/json", ...headers });
  if (keyIdOrNull !== null) sent.set("X-Sunvibe-Key-Id", keyIdOrNull);
  if (timestampOrNull !== null) sent.set("X-Sunvibe-Timestamp", timestampOrNull);
  if (signature !== null) sent.set("X-Sunvibe-Signature", signature);
  const init = { method: "POST", headers: sent, body, ...(body instanceof ReadableStream ? { duplex: "half" } : {}) };
  return handleListingPageSignal(new Request("http://localhost:3000/listing-pages/revalidation", init));
}

const statusOf = async (call?: Call) => (await signal(call)).status;
const dropped = () => vi.mocked(revalidateTag).mock.calls;

describe("handleListingPageSignal", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW_SECONDS * 1000 });
    vi.mocked(revalidateTag).mockReset();
    vi.stubEnv(ID, "key-0001");
    vi.stubEnv(PUBLIC, spki(first.publicKey));
    vi.stubEnv(ID_NEXT, undefined);
    vi.stubEnv(PUBLIC_NEXT, undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("listingPageSignal_correctCall_204AndExpireZeroPerTag", async () => {
    const response = await signal({ body: '{"tags":["listings","listing-TD-7K3M-Q9TX","listing-sitemap"]}' });

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    // A profile name such as "max" would serve the removed page once more while it refreshes.
    expect(dropped()).toEqual([
      ["listings", { expire: 0 }],
      ["listing-TD-7K3M-Q9TX", { expire: 0 }],
      ["listing-sitemap", { expire: 0 }],
    ]);
  });

  it("listingPageSignal_eitherConfiguredKey_accepted", async () => {
    vi.stubEnv(ID_NEXT, "key-0002");
    vi.stubEnv(PUBLIC_NEXT, spki(second.publicKey));

    expect(await statusOf()).toBe(204);
    expect(await statusOf({ keyIdOrNull: "key-0002", signWith: second.privateKey })).toBe(204);

    // The second pair alone, and read at each call: a rotation needs no new build.
    vi.stubEnv(ID, undefined);
    vi.stubEnv(PUBLIC, undefined);
    expect(await statusOf({ keyIdOrNull: "key-0002", signWith: second.privateKey })).toBe(204);
    expect(await statusOf()).toBe(401);
  });

  it("listingPageSignal_unknownOrMissingKeyId_refused", async () => {
    vi.stubEnv(ID_NEXT, "key-0002");
    vi.stubEnv(PUBLIC_NEXT, spki(second.publicKey));

    for (const keyIdOrNull of [null, "", "key-0003", "KEY-0001", "key-0001,key-0001"]) {
      expect(await statusOf({ keyIdOrNull }), String(keyIdOrNull)).toBe(401);
    }
    // The other key's id names the other key.
    expect(await statusOf({ keyIdOrNull: "key-0002" })).toBe(401);
    // An id outside the contract's form is no id, also where the host sets it.
    for (const id of ["key 0001", "k".repeat(41)]) {
      vi.stubEnv(ID, id);
      expect(await statusOf({ keyIdOrNull: id }), id).toBe(401);
    }
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_noOrMalformedKey_refused", async () => {
    const right = spki(first.publicKey);
    const pairs: [string, string | undefined, string | undefined][] = [
      ["nothing set", undefined, undefined],
      ["an id without a key", "key-0001", undefined],
      ["a key without an id", undefined, right],
      ["an empty key", "key-0001", ""],
      ["no base64", "key-0001", "not a key"],
      ["a space inside", "key-0001", `${right.slice(0, 20)} ${right.slice(20)}`],
      ["no padding", "key-0001", right.replace(/=+$/, "")],
      ["cut short", "key-0001", right.slice(0, 40)],
      // The same length as an Ed25519 key, and another algorithm.
      ["X25519", "key-0001", spki(generateKeyPairSync("x25519").publicKey)],
      ["P-256", "key-0001", spki(generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey)],
    ];
    for (const [name, id, key] of pairs) {
      vi.stubEnv(ID, id);
      vi.stubEnv(PUBLIC, key);
      expect(await statusOf(), name).toBe(401);
    }
    // Half of each pair is no pair.
    vi.stubEnv(ID, "key-0001");
    vi.stubEnv(PUBLIC, undefined);
    vi.stubEnv(ID_NEXT, undefined);
    vi.stubEnv(PUBLIC_NEXT, right);
    expect(await statusOf()).toBe(401);
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_timestampWindow_fiveMinutesEitherWay", async () => {
    for (const seconds of [-300, -299, 299, 300]) {
      expect(await statusOf({ timestampOrNull: String(NOW_SECONDS + seconds) }), `${seconds}`).toBe(204);
    }
    vi.mocked(revalidateTag).mockReset();
    for (const seconds of [-301, 301]) {
      expect(await statusOf({ timestampOrNull: String(NOW_SECONDS + seconds) }), `${seconds}`).toBe(401);
    }
    // One to fifteen decimal digits and nothing else, though each of these is signed as it is sent.
    const now = String(NOW_SECONDS);
    for (const timestampOrNull of [null, "", `+${now}`, `${now}.0`, "1.79827e9", "0x6B2F8670", now.padStart(16, "0")]) {
      expect(await statusOf({ timestampOrNull }), String(timestampOrNull)).toBe(401);
    }
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_oneByteChanged_refused", async () => {
    // Each changed call would be a correct one if it were signed as it is.
    expect(await statusOf({ body: BODY.replace("Q9TX", "Q9TY"), signedBody: BODY })).toBe(401);
    expect(await statusOf({ body: `${BODY} `, signedBody: BODY })).toBe(401);
    expect(await statusOf({ timestampOrNull: String(NOW_SECONDS + 1), signedTimestamp: String(NOW_SECONDS) })).toBe(401);
    const bytes = Buffer.from(signatureOf(BODY), "base64");
    bytes[10] ^= 1;
    expect(await statusOf({ signatureOrNull: bytes.toString("base64") })).toBe(401);
    expect(await statusOf({ signWith: second.privateKey })).toBe(401);
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_signatureForm_strictBase64", async () => {
    // A signature with a character the URL-safe alphabet writes in another way: nearly every one has one.
    let timestamp = NOW_SECONDS;
    while (!/[+/]/.test(signatureOf(BODY, String(timestamp)))) timestamp++;
    const timestampOrNull = String(timestamp);
    const right = signatureOf(BODY, timestampOrNull);
    expect(await statusOf({ timestampOrNull, signatureOrNull: right })).toBe(204);
    vi.mocked(revalidateTag).mockReset();

    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const forms: Record<string, string | null> = {
      missing: null,
      empty: "",
      "no padding": right.replace(/=+$/, ""),
      "the URL-safe alphabet": right.replaceAll("+", "-").replaceAll("/", "_"),
      "a space inside": `${right.slice(0, 20)} ${right.slice(20)}`,
      // The same 64 bytes to a lenient reader: only the unused bits of the last character differ.
      "unused bits set": `${right.slice(0, 85)}${alphabet[alphabet.indexOf(right[85]) + 1]}==`,
      hex: Buffer.from(right, "base64").toString("hex"),
      "65 bytes": Buffer.concat([Buffer.from(right, "base64"), Buffer.from([0])]).toString("base64"),
      "63 bytes": Buffer.from(right, "base64").subarray(0, 63).toString("base64"),
    };
    for (const [name, signatureOrNull] of Object.entries(forms)) {
      expect(await statusOf({ timestampOrNull, signatureOrNull }), name).toBe(401);
    }
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_bodyOverTheLimit_refused", async () => {
    let cancelled = false;
    let chunksRead = 0;
    /** The text in chunks of 200 bytes: no Content-Length at all. */
    const streamed = (text: string) =>
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            const chunk = text.slice(chunksRead * 200, (chunksRead + 1) * 200);
            chunksRead++;
            if (chunk) controller.enqueue(new TextEncoder().encode(chunk));
            else controller.close();
          },
          cancel() {
            cancelled = true;
          },
        },
        { highWaterMark: 0 },
      );

    expect(await statusOf({ body: bodyOf(1024) })).toBe(204);
    expect(await statusOf({ body: streamed(bodyOf(1024)), signedBody: bodyOf(1024) })).toBe(204);
    vi.mocked(revalidateTag).mockReset();

    // Both are signed correctly. The length a caller names is never trusted.
    expect(await statusOf({ body: bodyOf(1025), headers: { "Content-Length": "51" } })).toBe(401);
    chunksRead = 0;
    expect(await statusOf({ body: streamed(bodyOf(1025)), signedBody: bodyOf(1025) })).toBe(401);

    // A long body is not read to its end.
    chunksRead = 0;
    cancelled = false;
    expect(await statusOf({ body: streamed(bodyOf(100_000)), signedBody: bodyOf(100_000) })).toBe(401);
    expect(chunksRead).toBe(6);
    expect(cancelled).toBe(true);
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_tagNotAllowed_noneDropped", async () => {
    const good = "listing-TD-7K3M-Q9TX";
    const bodies = [
      { tags: [good, "listing-td-7k3m-q9tx"] },
      { tags: [good, "listing-TD-7K3M-Q9TI"] },
      { tags: [good, "listing-TD-7K3M-Q9T0"] },
      { tags: [good, "listing-"] },
      { tags: [good, "TD-7K3M-Q9TX"] },
      { tags: [good, `${good}\n`] },
      { tags: [good, `x${good}`] },
      { tags: [good, "listing-search"] },
      { tags: [good, "Listings"] },
      { tags: [good, ""] },
      { tags: [good, 1] },
      { tags: [good, null] },
      { tags: [good, ["listings"]] },
      { tags: [] },
      { tags: [good, "listings", "listing-sitemap", "listing-TD-2222-2222", "listing-TD-3333-3333"] },
      { tags: good },
      { tags: { 0: good, length: 1 } },
      { tags: [good], path: "/" },
      { tag: [good] },
      {},
    ];
    for (const body of bodies) {
      expect(await statusOf({ body: JSON.stringify(body) }), JSON.stringify(body)).toBe(401);
    }
    expect(dropped()).toEqual([]);

    // Four are allowed.
    const four = { tags: [good, "listings", "listing-sitemap", "listing-TD-2222-2222"] };
    expect(await statusOf({ body: JSON.stringify(four) })).toBe(204);
  });

  it("listingPageSignal_signedNoJson_refused", async () => {
    const bytes = (...parts: (string | number[])[]) =>
      new Uint8Array(Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part) : Buffer.from(part)))));
    const bodies: Record<string, string | Uint8Array<ArrayBuffer>> = {
      empty: "",
      text: "listings",
      "cut short": BODY.slice(0, -1),
      "two values": `${BODY}${BODY}`,
      null: "null",
      number: "1",
      string: '"listings"',
      list: '["listings"]',
      "a byte order mark": bytes([0xef, 0xbb, 0xbf], BODY),
      "no UTF-8": bytes('{"tags":["listings', [0xff], '"]}'),
    };
    for (const [name, body] of Object.entries(bodies)) {
      expect(await statusOf({ body }), name).toBe(401);
    }
    expect(dropped()).toEqual([]);
  });

  it("listingPageSignal_everyRefusal_sameAnswer", async () => {
    const refusals: Record<string, Call> = {
      "no key id": { keyIdOrNull: null },
      "unknown key id": { keyIdOrNull: "key-0009" },
      "no timestamp": { timestampOrNull: null },
      "old timestamp": { timestampOrNull: String(NOW_SECONDS - 3600) },
      "no signature": { signatureOrNull: null },
      "wrong signature": { signWith: second.privateKey },
      "long body": { body: bodyOf(1025) },
      "no JSON": { body: "listings" },
      "a tag not allowed": { body: '{"tags":["home"]}' },
    };
    for (const [name, call] of Object.entries(refusals)) {
      const response = await signal(call);
      expect([response.status, await response.text(), [...response.headers]], name).toEqual([
        401,
        '{"code":"UNAUTHORIZED"}',
        [["content-type", "application/json"]],
      ]);
    }
    vi.stubEnv(PUBLIC, undefined);
    const unconfigured = await signal();
    expect([unconfigured.status, await unconfigured.text(), [...unconfigured.headers]]).toEqual([
      401,
      '{"code":"UNAUTHORIZED"}',
      [["content-type", "application/json"]],
    ]);
  });

  it("listingPageSignal_badSignature_bodyNeverParsed", async () => {
    const parse = vi.spyOn(JSON, "parse");
    const refused = await signal({ signWith: second.privateKey });
    const parsedWhenRefused = parse.mock.calls.length;
    const accepted = await signal();
    const parsedInAll = parse.mock.calls.length;
    parse.mockRestore();

    expect([refused.status, parsedWhenRefused]).toEqual([401, 0]);
    // The spy sees the parse of a call whose signature is right.
    expect([accepted.status, parsedInAll]).toEqual([204, 1]);
  });

  it("listingPageSignal_refusal_logsNothing", async () => {
    const methods = (["debug", "error", "info", "log", "trace", "warn"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );

    const statuses = [
      await statusOf({ keyIdOrNull: "key-0009" }),
      await statusOf({ signWith: second.privateKey }),
      await statusOf({ body: bodyOf(1025) }),
      await statusOf({ body: "listings" }),
      await statusOf({ body: '{"tags":["home"]}' }),
    ];
    vi.stubEnv(PUBLIC, "not a key");
    statuses.push(await statusOf());

    expect(statuses).toEqual([401, 401, 401, 401, 401, 401]);
    for (const method of methods) expect(method).not.toHaveBeenCalled();
  });
});
