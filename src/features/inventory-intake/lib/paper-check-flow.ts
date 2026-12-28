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

const withKey = (message: IntakeMessage, key: IntakeKey): IntakeMessage => ({ ...message, key });

export function contextAnswer(result: ApiResult<PaperCheckContext>): ContextAnswer {
  if (result.ok) return { kind: "open", context: result.data };
  const kind = toIntakeUiError(result)?.kind;
  if (kind === "state" || kind === "path-closed") return { kind: "nothing" };
  const failure = commandFailure(result);
  if (failure.kind === "leave" || failure.kind === "session") return failure;
  const message = failure.message ?? { key: "errors.retry" };
  return { kind: "failed", message: kind === "check-not-allowed" ? withKey(message, "errors.check-not-allowed-paper") : message };
}

/** Sends one command of the panel's forms, and says `done` above the steps when it went through. */
export type SendPaperCheck = (command: () => Promise<ApiResult<IntakeBlock>>, done: IntakeKey) => Promise<CommandState>;

type PaperCheckDeps = {
  send(): Promise<ApiResult<IntakeBlock>>;
  /** Reads the block again. */
  reload(): Promise<unknown>;
  /** Reads the evidence again; what is on screen stays until the answer. */
  reread(): Promise<void>;
};

/** Refusals that say something else to a checker than to the Sale. */
const CHECKER_WORDS: Partial<Record<IntakeKey, IntakeKey>> = {
  "errors.check-not-allowed": "errors.check-not-allowed-paper",
  "errors.contact-not-accepted": "paperCheck.contactNotAccepted",
  "errors.case-not-allowed": "paperCheck.cancelNotAllowed",
};

/**
 * Sends one command of a checker. A refusal that may rest on something new reads the block, then the evidence, before it
 * answers; so does a refused number of the landlord's record, because the evidence then names the reason to refuse with.
 */
export async function runPaperCheck({ send, reload, reread }: PaperCheckDeps): Promise<CommandStep<IntakeBlock>> {
  const result = await send();
  if (result.ok) return { kind: "done", data: result.data };
  const failure = commandFailure(result);
  if (failure.kind === "leave" || failure.kind === "session" || failure.message === undefined) return failure;
  const words = CHECKER_WORDS[failure.message.key];
  const message = words === undefined ? failure.message : withKey(failure.message, words);
  const readsAgain = failure.kind === "message" ? failure.reload : failure.message.key === "errors.contact-not-accepted";
  if (!readsAgain) return failure;
  await reload();
  await reread();
  return { kind: "message", message, reload: true };
}
