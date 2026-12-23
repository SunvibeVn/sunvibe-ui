import type { ChecklistGroupPath } from "../../types";
import type { ChecklistUiError } from "../checklist-ui-error";

// One command of the checklist page at a time (survey-checklist AS-D3): saves, the submit, the takeover and the decision
// run in the order given, each on what the one before it left. A save without an answer goes again before the next one.

/** How a command ended, for those that wait behind it. */
export type CommandEnd =
  /** A 2xx, or nothing was sent. */
  | { kind: "answered" }
  /** `group`: the group of the save that was refused; null for the other commands. */
  | { kind: "refused"; error: ChecklistUiError; group: ChecklistGroupPath | null }
  | { kind: "unanswered"; error: ChecklistUiError };

export type Command<T> = {
  /** The group of a pressed Save; null for the others. */
  group: ChecklistGroupPath | null;
  run(): Promise<{ value: T; end: CommandEnd }>;
  /** The value of a command that was not started because of `error`. */
  giveUp(error: ChecklistUiError): T;
};

export type CommandFlow = {
  /** What a person asked for: it waits its turn. */
  run<T>(command: Command<T>): Promise<T>;
  /** What the page does by itself: it never waits. Null when something runs already. */
  runIfFree(send: () => Promise<CommandEnd>): Promise<CommandEnd | null>;
  busy(): boolean;
  /** Tells `listener` when nothing runs or waits any more; answers how to stop that. */
  onFree(listener: () => void): () => void;
};

type CommandFlowDeps = {
  /** A save without an answer is kept. */
  kept(): boolean;
  /** The server named a time (429) before which the kept save must not go. */
  waitingFor429(): boolean;
  /** The user of the page is still the one who is signed in. */
  sameUser(): boolean;
  /** Sends the kept save once more. */
  resend(): Promise<CommandEnd>;
};

const ANSWERED: CommandEnd = { kind: "answered" };
const NO_ANSWER: CommandEnd = { kind: "unanswered", error: { kind: "retry" } };
/** Asked right before each start: the token of the tab may be another person's before the page is taken away (AS-16). */
const ANOTHER_USER: CommandEnd = { kind: "unanswered", error: { kind: "unavailable" } };

/** The refusals that say the person may do nothing here any more. */
const NO_ACCESS: readonly ChecklistUiError["kind"][] = ["forbidden", "not-found", "read-only", "takeover-required"];

/** The error for which a command behind `end` is not started, or null when it runs. */
function stopsAt(end: CommandEnd, group: ChecklistGroupPath | null): ChecklistUiError | null {
  if (end.kind === "answered") return null;
  if (end.kind === "unanswered" || NO_ACCESS.includes(end.error.kind)) return end.error;
  return end.error.kind === "stale" && group !== null && end.group === group ? end.error : null;
}

export function createCommandFlow(deps: CommandFlowDeps): CommandFlow {
  let running = false;
  /** The commands that wait, in order; each is given the end of the one before it. */
  const waiting: ((before: CommandEnd) => void)[] = [];
  const listeners = new Set<() => void>();

  const finish = (end: CommandEnd) => {
    running = false;
    const next = waiting.shift();
    if (next !== undefined) next(end);
    else for (const listener of [...listeners]) listener();
  };

  async function turn<T>(command: Command<T>, before: CommandEnd): Promise<{ value: T; end: CommandEnd }> {
    const stopped = (end: CommandEnd) => {
      const error = stopsAt(end, command.group);
      return error === null ? null : { value: command.giveUp(error), end };
    };
    const behind = stopped(before);
    if (behind !== null) return behind;
    if (deps.sameUser() && deps.kept()) {
      const resent = stopped(deps.waitingFor429() ? NO_ANSWER : await deps.resend());
      if (resent !== null) return resent;
    }
    return (deps.sameUser() ? null : stopped(ANOTHER_USER)) ?? command.run();
  }

  return {
    run<T>(command: Command<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const start = (before: CommandEnd) => {
          running = true;
          turn(command, before).then(
            ({ value, end }) => {
              finish(end);
              resolve(value);
            },
            (error: unknown) => {
              finish(ANSWERED);
              reject(error);
            },
          );
        };
        if (running) waiting.push(start);
        else start(ANSWERED);
      });
    },

    async runIfFree(send) {
      if (running) return null;
      if (!deps.sameUser()) return ANOTHER_USER;
      running = true;
      let end = ANSWERED;
      try {
        end = await send();
        return end;
      } finally {
        finish(end);
      }
    },

    busy: () => running,

    onFree(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
