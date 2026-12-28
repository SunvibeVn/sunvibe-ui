"use client";

import { useState } from "react";

/** The two ends of one kind of read: who asks for it and waits, and the effect that makes it. */
export type AwaitedRead = {
  /** Has `start` begin a read; resolves once one begun since has answered, with whether it brought the data. */
  ask: (start: () => void) => Promise<boolean>;
  /** The effect begins a read; it calls what it gets with the answer. A read that is dropped leaves its askers to the next. */
  begin: () => (read: boolean) => void;
};

function awaitedRead(): AwaitedRead {
  const waiting = new Set<(read: boolean) => void>();
  return {
    ask: (start) =>
      new Promise((resolve) => {
        waiting.add(resolve);
        start();
      }),
    begin: () => {
      const asked = [...waiting];
      return (read) => {
        for (const resolve of asked) if (waiting.delete(resolve)) resolve(read);
      };
    },
  };
}

/**
 * Lets a command wait for a read that an effect makes (SV-523): after an outcome nobody knows, a form of the listing page
 * may send again only once the page was read again.
 */
export function useAwaitedRead(): AwaitedRead {
  const [read] = useState(awaitedRead);
  return read;
}
