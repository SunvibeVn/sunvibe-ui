import type { SessionSnapshot } from "@/features/auth/client";
import type { OwnerLeadsKey } from "@/features/lead-shared";

import type { Held, HeldReason } from "./autosave-flow";

const HELD_KEY = {
  correction: "checklist.panel.heldCorrection",
  cascade: "checklist.panel.heldCascade",
  risks: "checklist.panel.heldRisks",
  group: "checklist.panel.heldGroup",
  invalid: "checklist.panel.heldInvalid",
  number: "checklist.panel.heldNumber",
  other: "checklist.panel.heldOther",
} as const satisfies Record<HeldReason, OwnerLeadsKey>;

const STATE_KEY = {
  sending: "checklist.panel.saving",
  session: "checklist.panel.notSavedSession",
  network: "checklist.panel.notSavedNetwork",
  refused: "checklist.panel.notSavedRefused",
} as const satisfies Record<string, OwnerLeadsKey>;

/** The session is not back. After a refusal only "Try again" tries, so the sentence does not ask to wait (AS-D8). */
export const sessionText = (cause: SessionSnapshot["cause"]) =>
  cause === "refused" ? ("checklist.panel.notSavedSessionRefused" as const) : ("checklist.panel.notSavedSession" as const);

/**
 * What a group says about the saves the page makes by itself (survey-checklist autosave spec, section 5); null: nothing
 * beyond "Unsaved changes". What stops the save as a whole is said before what an edit waits for.
 */
export function autosaveText({ state, held }: { state: keyof typeof STATE_KEY | "waiting"; held: Held | null }): { key: OwnerLeadsKey; count?: number } | null {
  if (state !== "waiting") return { key: STATE_KEY[state] };
  return held === null ? null : { key: HELD_KEY[held.reason], count: held.count };
}
