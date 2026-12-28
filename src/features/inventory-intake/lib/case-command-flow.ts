import type { ApiResult } from "@/features/auth/client";

import type { InventoryCase } from "../types";

import { type CommandStep, runCommand } from "./intake-command";
import type { IntakeKey } from "./labels";

// The steps of one command about a duplicate case (property-create paper owner PU-6), with its calls injected.

/** Refusals that say that this person has no right here. */
const NO_RIGHT: ReadonlySet<IntakeKey> = new Set(["errors.case-not-allowed", "errors.forbidden"]);

type CaseCommandDeps = {
  send(): Promise<ApiResult<InventoryCase>>;
  /** Reads the case again; null when nothing new is shown. */
  reload(): Promise<InventoryCase | null>;
};

export type CaseCommandResult = {
  step: CommandStep<InventoryCase>;
  /** The case as it was read after a refusal; null when nothing was read. */
  read: InventoryCase | null;
  /** No right, and no read that says what this person may still see: the names on screen go. */
  mustForget: boolean;
  /** The answer was lost, so the command may have been stored. Not when the server says that it stored nothing. */
  mayBeStored: boolean;
};

export async function runCaseCommand({ send, reload }: CaseCommandDeps): Promise<CaseCommandResult> {
  const seen: { read: InventoryCase | null; nothingStored: boolean } = { read: null, nothingStored: false };
  const step = await runCommand({
    send: async () => {
      const result = await send();
      seen.nothingStored = !result.ok && result.kind === "http" && result.code === "CHANGE_IN_PROGRESS";
      return result;
    },
    reload: async () => {
      seen.read = await reload();
    },
  });
  const { read } = seen;
  if (step.kind !== "message") return { step, read, mustForget: false, mayBeStored: false };
  const { key } = step.message;
  return {
    // Its words say that the case has been read again.
    step: key === "errors.answer-required" && read === null ? { ...step, message: { ...step.message, key: "errors.retry" } } : step,
    read,
    mustForget: NO_RIGHT.has(key) && read === null,
    mayBeStored: key === "errors.retry" && !seen.nothingStored,
  };
}
