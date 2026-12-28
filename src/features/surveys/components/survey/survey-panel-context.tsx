"use client";

import { createContext, useContext } from "react";
import type { LeadDetail } from "@/features/lead-shared";
import type { Viewer } from "@/features/workspace";

import type { SurveyUiError } from "../../lib/survey-ui-error";
import type { ChecklistStarted, SurveyBlock, SurveyCommandResult } from "../../types";

/** The survey block of the lead as the page holds it (spec 6.1). */
export type SurveyState =
  | { state: "loading" }
  | { state: "ready"; block: NonNullable<SurveyBlock> }
  | { state: "error"; error: SurveyUiError };

/** The requirement changes older than those in the lead, as far as the page has read them. */
export type OlderRequirementChanges = {
  /** Newest first. */
  changes: NonNullable<LeadDetail["intentChanges"]>;
  /** There are changes older than all of these and those in the lead. */
  hasOlder: boolean;
  /** The read of more; an object when the last one failed. */
  older: "idle" | "loading" | { correlationId?: string };
};

/** The parts of the Survey section that send a command; they take the one lock of the lead page (CR-2). */
export type SurveyCommandSource = "survey" | "checklist" | "revision";

/**
 * What the lead page offers the Survey section inside it. Only exists while a lead of the signed-in user is loaded. The
 * lead page provides it, so this feature never reads the lead's own context.
 */
export type SurveyPanelController = {
  /** Signed-in user the lead was loaded for; the key of the drafts. */
  userId: string;
  leadId: string;
  /** The lead as last loaded or updated. */
  lead: LeadDetail;
  /** `lead.version`: send it as `expectedVersion` with an assign or status change. Taken from every 2xx. */
  version: number | undefined;
  viewer: Viewer;
  /** The survey block, read with the detail (one GET each, in parallel). */
  survey: SurveyState;
  /** Reads the survey block again (its retry). */
  reloadSurvey(): Promise<void>;
  olderChanges: OlderRequirementChanges;
  /** Reads the next page of older requirement changes; nothing while one is being read. */
  loadOlderChanges(): void;
  /**
   * Applies a survey command answer (A-23): the survey block is replaced, the lead takes its status and version, the
   * History row is appended. No reload.
   */
  applySurveyResult(result: SurveyCommandResult): void;
  /**
   * Applies a checklist start (survey-checklist spec 6.1): the History row is appended, the lead row is untouched. No
   * reload. True while the page shows the lead: only then it opens the checklist, as whoever went on to another page
   * stays there (SV-491).
   */
  applyChecklistStarted(result: ChecklistStarted): boolean;
  /**
   * Loads the detail and the survey block again (C-36, A-23: after an assign, a status or requirement change, or a
   * refused survey command). Resolves to true when the detail answer was applied;
   * false for a failure (the page shows it and keeps the old data), an answer made stale by a newer call, a user
   * change or a hidden page. A 404 leaves for the list and a 403 shows the forbidden notice, both by themselves.
   */
  reload(): Promise<boolean>;
  /**
   * True while a command (assign, status change, note, survey command or requirement change) is on its way: the
   * others are locked meanwhile (CR-2, Review Focus 5).
   */
  busy: boolean;
  /** Reports whether `source` has a command on its way. */
  setBusy(source: SurveyCommandSource, busy: boolean): void;
  /**
   * After a 404 of the lead: drops what was typed for it, then back to the list with the "not found or no longer
   * allowed" notice (C-37); keeps no lead id in the URL. On a page that no longer shows the lead it only drops the text
   * (SV-491).
   */
  leaveToList(): void;
};

const SurveyPanelContext = createContext<SurveyPanelController | null>(null);

export const SurveyPanelProvider = SurveyPanelContext.Provider;

export function useSurveyPanel(): SurveyPanelController {
  const controller = useContext(SurveyPanelContext);
  if (controller === null) throw new Error("useSurveyPanel must be used inside SurveyPanelProvider");
  return controller;
}
