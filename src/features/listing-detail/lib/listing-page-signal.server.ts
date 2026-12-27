import "server-only";

import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { revalidateTag } from "next/cache";

// The signed call by which the API drops stored listing pages (listing-detail E07-S4 spec 4.3 and E07S4-D11, ADR-012
// decision 6, ADR-001 "Amendment 2026-11-14"). It answers 204 after it dropped every tag, and one fixed 401 to anything
// else: no detail, and no log of a key, a signature, a code or a body. It reads no cookie and calls no API. A replay
// inside the time window only drops pages again, so there is no nonce.

/** The longest body: four tags fit in it several times. */
const MAX_BODY_BYTES = 1_024;
const MAX_TAGS = 4;
/** How far the call's time may lie from ours, either way. */
const TIME_WINDOW_MS = 300_000;

const KEY_ID = /^[a-z0-9-]{1,40}$/;
const UNIX_SECONDS = /^[0-9]{1,15}$/;
/** The tags the pages and the sitemap are stored with; a code in its canonical upper-case form. */
const ALLOWED_TAG = /^(listing-TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}|listing-sitemap|listings)$/;

const SIGNATURE_BYTES = 64;
/** An Ed25519 public key as SPKI DER: a fixed prefix of 12 bytes and the 32 of the key. */
const PUBLIC_KEY_BYTES = 44;

const refused = () => Response.json({ code: "UNAUTHORIZED" }, { status: 401 });

/** The raw body, or null above the limit. The bytes are counted as they arrive: a Content-Length is never trusted. */
async function readBody(request: Request): Promise<Buffer | null> {
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        // Not awaited: the answer does not depend on how the rest of the body ends.
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    // The caller went away in the middle of its body.
    return null;
  }
}

/**
 * The bytes of a standard base64 text with padding, when they are exactly as many as asked; else null. Node's own reader
 * skips the characters it does not know, so the text must be the one those bytes are written as (E07S4-P9).
 */
function base64Bytes(text: string, length: number): Buffer | null {
  const bytes = Buffer.from(text, "base64");
  return bytes.length === length && bytes.toString("base64") === text ? bytes : null;
}

/** The configured public key, or null when the text is no Ed25519 key. */
function publicKey(text: string): KeyObject | null {
  const der = base64Bytes(text, PUBLIC_KEY_BYTES);
  if (!der) return null;
  try {
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch {
    return null;
  }
}

/** The public keys set under this id, read at each call; two pairs may be set during a rotation (spec 4.5). */
function publicKeysOf(keyId: string): KeyObject[] {
  const pairs = [
    [process.env.LISTING_PAGE_SIGNAL_KEY_ID, process.env.LISTING_PAGE_SIGNAL_PUBLIC_KEY],
    [process.env.LISTING_PAGE_SIGNAL_KEY_ID_NEXT, process.env.LISTING_PAGE_SIGNAL_PUBLIC_KEY_NEXT],
  ];
  return pairs.map(([id, key]) => (id === keyId && key ? publicKey(key) : null)).filter((key) => key !== null);
}

/** Whether the headers hold a known key id, a time inside the window and that key's signature of the raw body. */
function isSigned(headers: Headers, body: Buffer): boolean {
  const keyId = headers.get("X-Sunvibe-Key-Id") ?? "";
  const timestamp = headers.get("X-Sunvibe-Timestamp") ?? "";
  const signature = base64Bytes(headers.get("X-Sunvibe-Signature") ?? "", SIGNATURE_BYTES);
  if (!KEY_ID.test(keyId) || !UNIX_SECONDS.test(timestamp) || !signature) return false;
  if (Math.abs(Date.now() - Number(timestamp) * 1_000) > TIME_WINDOW_MS) return false;
  const signed = Buffer.concat([Buffer.from(`v1:${timestamp}:`), body]);
  return publicKeysOf(keyId).some((key) => verify(null, signed, key, signature));
}

/** The tags of `{"tags":[...]}`, or null when the body is anything else or one of them is not allowed. */
function allowedTags(body: Buffer): string[] | null {
  let value: unknown;
  try {
    // Strict UTF-8, and a byte order mark stays, so that it is no JSON.
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body));
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Object.keys(value).length !== 1) return null;
  const { tags } = value as { tags?: unknown };
  if (!Array.isArray(tags) || tags.length === 0 || tags.length > MAX_TAGS) return null;
  return tags.every((tag): tag is string => typeof tag === "string" && ALLOWED_TAG.test(tag)) ? tags : null;
}

/**
 * Drops the stored pages of the tags in a call the API signed. The order is fixed: the body up to its limit, the key id,
 * the time and the signature over the raw bytes, and only then what the body says. `expire: 0` makes the next request wait
 * for a new page; a profile name such as "max" would serve the removed one once more.
 */
export async function handleListingPageSignal(request: Request): Promise<Response> {
  const body = await readBody(request);
  if (!body || !isSigned(request.headers, body)) return refused();
  const tags = allowedTags(body);
  if (!tags) return refused();
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return new Response(null, { status: 204 });
}
