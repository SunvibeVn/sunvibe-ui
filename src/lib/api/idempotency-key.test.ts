import { describe, expect, it } from "vitest";

import { newIdempotencyKey } from "./idempotency-key";

// Server rule for the Idempotency-Key header.
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

describe("newIdempotencyKey", () => {
  it("uses randomUUID when the browser has it", () => {
    expect(newIdempotencyKey({ randomUUID: () => "11111111-2222-4333-8444-555555555555", getRandomValues: (a) => a })).toBe(
      "11111111-2222-4333-8444-555555555555",
    );
  });

  it("builds a v4 UUID from getRandomValues outside a secure context (no randomUUID, e.g. a phone over http)", () => {
    const key = newIdempotencyKey({ getRandomValues: (array) => crypto.getRandomValues(array) });
    expect(key).toMatch(KEY_PATTERN);
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("sets the version and variant bits even when every random byte is 0xff", () => {
    const key = newIdempotencyKey({ getRandomValues: (array) => array.fill(0xff) });
    expect(key).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });
});
