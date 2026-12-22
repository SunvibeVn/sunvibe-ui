"use client";

import { useEffect, useState } from "react";

const FAST_MS = 3_000;
const SLOW_MS = 15_000;
/** How long the fast pace lasts, from the moment the photos being checked are these. */
const FAST_WINDOW_MS = 120_000;

type PhotoPollingOptions<T> = {
  /** The ids of the photos being checked, "" for none: a change starts the two minutes over. */
  checking: string;
  read: () => Promise<T>;
  /** Called for the last read started only; `owed`: this read, or one it replaced, followed a command. */
  onAnswer: (answer: T, owed: boolean) => void;
};

/** The one sequence of a section's reads and the timer of its polls; the hook's effects and callbacks drive it. */
function createReads<T>(first: PhotoPollingOptions<T>) {
  let options = first;
  /** The number of the last read started: the answer of any other is dropped. */
  let last = 0;
  let running = false;
  let owed = false;
  let fastUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const mayPoll = () => options.checking !== "" && !running && document.visibilityState === "visible";

  /** Times the next poll from now, or takes it away. */
  function arm() {
    clearTimeout(timer);
    if (!mayPoll()) return;
    timer = setTimeout(() => start(false), Date.now() + FAST_MS <= fastUntil ? FAST_MS : SLOW_MS);
  }

  /** Starts a read at once, whatever runs: from here on only its answer counts. */
  function start(afterCommand: boolean): void {
    clearTimeout(timer);
    last += 1;
    running = true;
    owed ||= afterCommand;
    void run(last);
  }

  async function run(number: number): Promise<void> {
    let answer: { value: T } | null = null;
    try {
      answer = { value: await options.read() };
    } catch {
      // No answer at all: the duty stays with the next read.
    }
    if (number !== last) return;
    running = false;
    if (answer !== null) {
      const followsCommand = owed;
      owed = false;
      options.onAnswer(answer.value, followsCommand);
    }
    arm();
  }

  return {
    start,
    use(next: PhotoPollingOptions<T>) {
      options = next;
    },
    /** Other photos are being checked: the fast pace starts over. */
    startOver() {
      fastUntil = Date.now() + FAST_WINDOW_MS;
      arm();
    },
    visibilityChanged() {
      if (mayPoll()) start(false);
      else arm();
    },
    stop() {
      clearTimeout(timer);
      last += 1;
      running = false;
    },
  };
}

/**
 * Every read of a revision's photo list (listing-publish E06-S12, spec section 6 "Polling" and "The last read started
 * wins", E06S12-P14). While a photo is being checked it reads the list every 3 seconds for two minutes, then every 15
 * seconds, waiting while the page is hidden and reading once at the return. The returned function starts a read at once,
 * for a command (`owed`) or for anything else. All of them are one sequence: only the last read started is answered, a
 * poll never starts beside another read, and the next poll is timed from the end of the last read that counted.
 */
export function usePhotoPolling<T>({ checking, read, onAnswer }: PhotoPollingOptions<T>): (owed: boolean) => void {
  const [reads] = useState(() => createReads<T>({ checking, read, onAnswer }));

  // Before the effects of the section, which start its reads.
  useEffect(() => {
    reads.use({ checking, read, onAnswer });
  });
  useEffect(() => {
    reads.startOver();
  }, [reads, checking]);
  useEffect(() => {
    document.addEventListener("visibilitychange", reads.visibilityChanged);
    return () => {
      document.removeEventListener("visibilitychange", reads.visibilityChanged);
      reads.stop();
    };
  }, [reads]);

  return reads.start;
}
