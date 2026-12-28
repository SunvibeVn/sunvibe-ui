"use client";

import { createContext, useContext } from "react";

import type { ChecklistUiError } from "../../lib/checklist-ui-error";
import type { Held } from "../../lib/checklist/autosave-flow";
import type { ChecklistDraft, DroppedEdit } from "../../lib/checklist/checklist-draft";
import type { GroupContext } from "../../lib/checklist/group-input";
import type { EarlierChecklist } from "../../lib/checklist/page-notices";
import type { GoneScope, PageMessage, PanelLocks } from "../../lib/checklist/page-state";
import type { DecisionResult } from "../../lib/checklist/review-model";
import type { ChecklistRules } from "../../schemas/checklist";
import type {
  ChecklistDecisionInput,
  ChecklistGroupPath,
  ChecklistSaveBody,
  ChecklistTakeoverInput,
  ChecklistView,
} from "../../types";

/** What the page does with the edits of a group by itself (survey-checklist, autosave spec section 5). */
export type GroupAutosave = {
  state: "sending" | "session" | "network" | "refused" | "waiting";
  /** Why edits wait for the person. */
  held: Held | null;
};
export type Autosave = {
  /** No entry: nothing to say beyond "unsaved" or "saved". */
  groups: Partial<Record<ChecklistGroupPath, GroupAutosave>>;
  /** The groups that cannot be saved for want of a connection or a session, in the order G1 to G8. */
  offline: readonly ChecklistGroupPath[];
  /** A leaving moment: what is ready goes now (AS-D1). */
  leaving(): void;
  /** Sends what is ready and waits for the answers; `view`: the checklist after the last of them. */
  sendReady(): Promise<{ kind: "sent"; view: ChecklistView | null } | { kind: "no-answer"; reason: "network" | "session" }>;
  /** Until the returned function is called no change goes for its time alone; a leaving moment still sends (AS-D11). */
  hold(): () => void;
};
export const NO_AUTOSAVE: Autosave = {
  groups: {},
  offline: [],
  leaving: () => undefined,
  sendReady: () => Promise.resolve({ kind: "sent", view: null }),
  hold: () => () => undefined,
};

/** What a save or a takeover gave the part that sent it; page-level outcomes (404, read-only) are handled already. */
export type CommandOutcome =
  | { kind: "saved" }
  /** `refused`: the server answered and does not take this body, though the class of the error is `retry` (AS-D7c). */
  | { kind: "failed"; error: ChecklistUiError; refused?: true };

/** A message the page shows above the tabs. */
export type ChecklistPageMessage =
  | PageMessage
  | "takeoverStale"
  | "takeoverNotAllowed"
  | "surveyorIneligible"
  | "alreadyDecided";

/** What the checklist page offers its parts (survey-checklist spec 6.2). Exists only while a checklist is loaded. */
export type ChecklistController = {
  userId: string;
  leadId: string;
  checklistId: string;
  view: ChecklistView;
  /** The code of every space this page has shown, one removed meanwhile included: it names the edits typed in it. */
  spaceCodes: ReadonlyMap<string, string>;
  /** The G1 spaces and scope on screen: the per-space lists and PARTS-only units of the other groups follow them. */
  ctx: GroupContext;
  /** Today and the visit's arrival date (Vietnam) and the viewer, for the page's checks. */
  rules: ChecklistRules;
  locks: PanelLocks;
  earlier: EarlierChecklist | null;
  /** Edits a G1 removal, a scope switch or "Save mine on top" dropped, per group ("Not kept: ..."). */
  notKept: Partial<Record<ChecklistGroupPath, DroppedEdit[]>>;
  addNotKept(group: ChecklistGroupPath, dropped: DroppedEdit[]): void;
  /** After a save of the group; a text the person typed stays unless `texts`: they dismissed it. */
  clearNotKept(group: ChecklistGroupPath, options?: { texts: boolean }): void;
  message: ChecklistPageMessage | null;
  /**
   * The turn of a group's Save among the commands of the page (survey-checklist AS-D3): the panel is locked from the
   * press, and `run` gets the view and the draft as they are when the turn comes. `giveUp`: the answer when the command
   * before it ended so that this one must not run.
   */
  turn<T>(
    group: ChecklistGroupPath,
    run: (at: { view: ChecklistView; draft: ChecklistDraft | null }) => Promise<T>,
    giveUp: (error: ChecklistUiError) => T,
  ): Promise<T>;
  /** Called inside `turn`. Saves a group; `cascade` for a G1 save that removes a space or switches the scope (every panel locks, A-12). */
  save<G extends ChecklistGroupPath>(group: G, body: ChecklistSaveBody[G], cascade: boolean): Promise<CommandOutcome>;
  /** The saves of each group that were answered with 200, whoever sent them. */
  answers: Partial<Record<ChecklistGroupPath, number>>;
  /** The page saves by itself. */
  autosave: Autosave;
  takeOver(input: ChecklistTakeoverInput): Promise<CommandOutcome>;
  /** Submits the revision on screen with the version read; every panel waits (survey-checklist submission 6.1). */
  submit(): Promise<CommandOutcome>;
  /**
   * Sends a decision; every panel waits. After a refusal that may hide a committed decision the page reads first
   * (spec 9.5), so the result says what stands.
   */
  decide(input: ChecklistDecisionInput): Promise<DecisionResult>;
  /**
   * A refusal the page answers itself; true when it did. A 404 drops the data and goes back to the list, with everything
   * typed for the lead when the lead or its checklist is `gone`, with the edits of this checklist and the reason of a
   * requalification when it may be one photo or snapshot.
   */
  fail(error: ChecklistUiError, gone: GoneScope): Promise<boolean>;
  reload(): Promise<unknown>;
  /** Grows with every 403 or 404 of a checklist call: the photos' object URLs are revoked (survey-media spec 6.2). */
  accessLost: number;
};

const ChecklistContext = createContext<ChecklistController | null>(null);

export const ChecklistProvider = ChecklistContext.Provider;

export function useChecklistPage(): ChecklistController {
  const controller = useContext(ChecklistContext);
  if (controller === null) throw new Error("useChecklistPage must be used inside ChecklistPage");
  return controller;
}
