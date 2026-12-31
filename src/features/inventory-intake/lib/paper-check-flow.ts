import type { ApiResult } from "@/features/auth/client";

import { toIntakeUiError } from "../services/intake-api";
import type { IntakeBlock, PaperCheckContext } from "../types";

import { commandFailure, type CommandState, type CommandStep, type IntakeMessage } from "./intake-command";
import type { IntakeKey } from "./labels";

// The steps of a checker's read and commands (property-create paper owner PU-8), with their calls injected.

export type ContextAnswer =
  | { kind: "open"; context: PaperCheckContext }
  /** No evidence waits and none is accepted, or the lead is no longer on paper. */
  | { kind: "nothing" }
  | { kind: "leave" }
  /** The session screens answer. */
  | { kind: "session" }
  | { kind: "failed"; message: IntakeMessage };

/** Refusals that say something else to a checker than to the Sale, or than on the page of a duplicate case. */
const CHECKER_WORDS: Partial<Record<IntakeKey, IntakeKey>> = {
  "errors.check-not-allowed": "errors.check-not-allowed-paper",
  "errors.contact-not-accepted": "paperCheck.contactNotAccepted",
  "errors.case-not-allowed": "paperCheck.cancelNotAllowed",
};

const inCheckerWords = (message: IntakeMessage): IntakeMessage => ({ ...message, key: CHECKER_WORDS[message.key] ?? message.key });

export function contextAnswer(result: ApiResult<PaperCheckContext>): ContextAnswer {
  if (result.ok) {
    return { kind: "open", context: result.data };
  }
  const kind = toIntakeUiError(result)?.kind;
  if (kind === "state" || kind === "path-closed") return { kind: "nothing" };
  const failure = commandFailure(result);
  if (failure.kind === "leave" || failure.kind === "session") return failure;
  return { kind: "failed", message: inCheckerWords(failure.message ?? { key: "errors.retry" }) };
}

/** Evidence that somebody chose was refused or cancelled meanwhile; the lead itself is still there. */
export function evidenceGoneMessage(result: ApiResult<unknown>): IntakeMessage {
  const correlationId = toIntakeUiError(result)?.correlationId;
  return { key: "errors.stale", ...(correlationId === undefined ? {} : { correlationId }) };
}

/** Sends one command of the panel's forms, and says `done` above the steps when it went through. */
export type SendPaperCheck = (command: () => Promise<ApiResult<IntakeBlock>>, done: IntakeKey) => Promise<CommandState>;

/**
 * Sends one command about the landlord from the panel; its answer shows nothing new, so the page reads again. `words`: what a
 * refusal says here in place of the general words. `gone`: the same for evidence that is over. `rereadsAt`: see
 * `runPaperCheck`. `finishes`: nothing waits any more once it went through.
 */
export type SendLandlordCheck = <T>(
  command: () => Promise<ApiResult<T>>,
  options: {
    done: IntakeKey;
    words: Partial<Record<IntakeKey, IntakeKey>>;
    gone?: IntakeKey;
    rereadsAt?: readonly string[];
    finishes?: boolean;
    onStored?(): void;
  },
) => Promise<CommandState>;

type PaperCheckDeps<T> = {
  send(): Promise<ApiResult<T>>;
  /** Reads the block again. */
  reload(): Promise<unknown>;
  /** Reads the evidence again; what is on screen stays until the answer. */
  reread(): Promise<void>;
  /**
   * Given when the evidence on screen was chosen by its id: a 404 then speaks of that evidence, and the read of the block tells
   * whether the lead is gone. It takes that evidence off the screen, and a person asks for the next look.
   */
  evidenceGone?(): void;
  /** Fields whose refusal means that something new has to be read; it stays at its field all the same. */
  rereadsAt?: readonly string[];
};

/** Parts of an acceptance that a stop on another lead can make wrong: it moves no version here, so no conflict tells (4.7). */
const MOVED_BY_A_STOP: ReadonlySet<string> = new Set(["contactedAt", "stillWantsAdvertising", "stoppedPropertyCode"]);

/**
 * Sends one command of a checker. A refusal that may rest on something new reads the block, then the evidence, before it
 * answers; so does a refused number of the landlord's record, because the evidence then names the reason to refuse with.
 * A refused time or answer about a stopped home reads them too, and stays at its field: the words go by what was read.
 */
export async function runPaperCheck<T>({ send, reload, reread, evidenceGone, rereadsAt = [] }: PaperCheckDeps<T>): Promise<CommandStep<T>> {
  const result = await send();
  if (result.ok) return { kind: "done", data: result.data };
  const failure = commandFailure(result);
  if (failure.kind === "leave" && evidenceGone !== undefined) {
    await reload();
    evidenceGone();
    return { kind: "message", message: evidenceGoneMessage(result), reload: true };
  }
  if (failure.kind === "fields" && failure.fields.some((field) => rereadsAt.includes(field))) {
    await reload();
    await reread();
    return failure;
  }
  if (failure.kind === "leave" || failure.kind === "session" || failure.message === undefined) return failure;
  const contact = failure.message.key === "errors.contact-not-accepted";
  const maybeStopped =
    failure.kind === "fields" && failure.message.key === "errors.check-incomplete" && failure.fields.some((field) => MOVED_BY_A_STOP.has(field));
  if (failure.kind === "message" ? !failure.reload : !contact && !maybeStopped) return failure;
  await reload();
  await reread();
  return maybeStopped ? failure : { kind: "message", message: inCheckerWords(failure.message), reload: true };
}
