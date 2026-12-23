import { newIdempotencyKey } from "@/lib/api/idempotency-key";

export type IdempotencyKeys = {
  /** The key of this serialized body: the same one for every retry, a new one as soon as the body differs. */
  keyFor(body: string): string;
  /** Gives the current body a new key (after 409 IDEMPOTENCY_KEY_REUSED). */
  renew(): void;
  /** Forgets the body and its key (after a success). */
  reset(): void;
};

/** Holds the Idempotency-Key of the last body sent (handoff 2.3). Only the latest body is remembered. */
export function createIdempotencyKeys(newKey: () => string = () => newIdempotencyKey()): IdempotencyKeys {
  let current: { body: string; key: string } | undefined;
  return {
    keyFor(body) {
      if (current?.body !== body) current = { body, key: newKey() };
      return current.key;
    },
    renew() {
      if (current) current = { body: current.body, key: newKey() };
    },
    reset() {
      current = undefined;
    },
  };
}
