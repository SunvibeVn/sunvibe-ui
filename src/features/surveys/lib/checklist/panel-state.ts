import type { ChecklistProblems } from "../../schemas/checklist";
import type { ChecklistGroupPath } from "../../types";
import type { ChecklistUiError } from "../checklist-ui-error";

// The save status of one group panel (survey-checklist spec 6.2): idle (saved or with unsaved changes, read from the
// draft), "Saving…", "Not saved: <reason>", or the correction box open. A second Save while one runs is ignored
// (Review Focus 3).

/** Why a save did not happen; each has its text in `checklist.panel`. */
export type NotSavedReason = "invalid" | "server" | "failed" | "network" | "session" | "refused" | "forbidden" | "ineligible" | "stale";

export type PanelState = {
  status: "idle" | "saving" | "failed" | "correction";
  reason: NotSavedReason | null;
  /** Problems by JSON path: the page's checks, or the server's 400 fields. */
  problems: ChecklistProblems;
  /** The correction box was opened by the server's 400 on `correction` (an entry put back, A-29). */
  serverCorrection: boolean;
  /** `stale`: the other group whose version was stale, null for this group (spec 6.3). */
  staleGroup?: ChecklistGroupPath | null;
};

export const idle = (): PanelState => ({ status: "idle", reason: null, problems: {}, serverCorrection: false });

/** Starts a save; not accepted while one runs (a double click sends one PUT). */
export function startSave(state: PanelState): { state: PanelState; accepted: boolean } {
  if (state.status === "saving") return { state, accepted: false };
  return { state: { ...state, status: "saving", reason: null }, accepted: true };
}

export type PanelEvent =
  | { type: "saved" }
  | { type: "failed"; reason: NotSavedReason; staleGroup?: ChecklistGroupPath | null }
  | { type: "invalid"; problems: ChecklistProblems; reason?: NotSavedReason }
  | { type: "correction"; server: boolean }
  | { type: "cancel" };

/** The state after `event`; the marks of an earlier try stay only while they are what this one is refused for. */
export function panelEvent(state: PanelState, event: PanelEvent): PanelState {
  switch (event.type) {
    case "saved":
    case "cancel":
      return idle();
    case "failed":
      return event.staleGroup === undefined
        ? { ...state, status: "failed", reason: event.reason, problems: {} }
        : { ...state, status: "failed", reason: event.reason, problems: {}, staleGroup: event.staleGroup };
    case "invalid":
      return { ...state, status: "failed", reason: event.reason ?? "invalid", problems: event.problems };
    case "correction":
      return { ...state, status: "correction", reason: null, problems: {}, serverCorrection: event.server };
  }
}

/**
 * What a refused save does to its panel (spec 6.3): a 400 naming `correction` opens the correction box with the edits
 * kept (BR-22, A-29); other 400 paths go to their fields; a 409 on a version names the group that changed, and the
 * compare view follows once the page has read again; the page answers 404, 403, read-only and an ended session itself.
 * A session that cannot be restored for now leaves the page on screen (SV-191), so the panel says it was not saved.
 * `refused`: the server answered and does not take this body, whatever the network does (survey-checklist AS-D7c).
 */
export function saveFailureEvent(error: ChecklistUiError, refused = false): PanelEvent {
  switch (error.kind) {
    case "correction-required":
      return { type: "correction", server: true };
    case "validation": {
      const problems: ChecklistProblems = {};
      for (const path of Object.keys(error.fieldErrors ?? {})) problems[path] = "server";
      return { type: "invalid", problems, reason: "server" };
    }
    case "form":
      return { type: "failed", reason: "server" };
    case "retry":
      return { type: "failed", reason: refused ? "refused" : "network" };
    case "unavailable":
      return { type: "failed", reason: "session" };
    case "surveyor-ineligible":
      return { type: "failed", reason: "ineligible" };
    case "forbidden":
      return { type: "failed", reason: "forbidden" };
    case "stale":
      return { type: "failed", reason: "stale", staleGroup: error.staleGroup ?? null };
    case "not-allowed":
    case "already-started":
      return { type: "failed", reason: "failed" };
    default:
      return { type: "cancel" };
  }
}
