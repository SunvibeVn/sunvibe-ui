"use client";

import { useLayoutEffect, useState } from "react";

/** The two ends of one kind of read: who asks for it and waits, and the effect that makes it. */
export type AwaitedRead = {
  /**
   * Has `start` begin a read; resolves once one begun since has answered, with whether it brought the data. False at once
   * when the component goes, or Next hides its route: a form action left waiting would hold back every link of the tab.
   */
  ask: (start: () => void) => Promise<boolean>;
  /** The effect begins a read; it calls what it gets with the answer. A read that is dropped leaves its askers to the next. */
  begin: () => (read: boolean) => void;
};

function awaitedRead(): AwaitedRead & { show: () => () => void } {
  const waiting = new Set<(read: boolean) => void>();
  let shown = false;
  const settle = (asked: readonly ((read: boolean) => void)[], read: boolean) => {
    for (const resolve of asked) if (waiting.delete(resolve)) resolve(read);
  };
  return {
    ask: (start) => {
      if (!shown) return Promise.resolve(false);
      return new Promise((resolve) => {
        waiting.add(resolve);
        start();
      });
    },
    begin: () => {
      const asked = [...waiting];
      return (read) => settle(asked, read);
    },
    show: () => {
      shown = true;
      return () => {
        shown = false;
        settle([...waiting], false);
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
  useLayoutEffect(() => read.show(), [read]);
  return read;
}
