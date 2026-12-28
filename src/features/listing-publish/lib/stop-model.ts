import type { ApiResult } from "@/features/auth/client";

import type { ListingStops } from "../types";

import type { ListingKey } from "./revision-text";
import { notEligibleKey, pauseReasonKey, returnStateKey, takedownReasonKey } from "./stop-text";

type StateCode = Exclude<ListingStops["state"], "ARCHIVED">;

/**
 * The section's sentence of each state: Unpublished and Published have their own; a Paused or an Urgently unpublished
 * listing is said by its open record's sentence ("Paused since {time}: {reason}."), so it has none here. No sentence is
 * a bare state label (E06S8-D14).
 */
const STATE_SENTENCES: Record<StateCode, ListingKey | null> = {
  UNPUBLISHED: "stops.states.UNPUBLISHED",
  PUBLISHED: "stops.states.PUBLISHED",
  PAUSED: null,
  URGENTLY_UNPUBLISHED: null,
};

/**
 * "Pause and urgent unpublish" on the listing page (listing-publish US-8, spec section 6, E06S8-D10, D14). `none`: the
 * one 404 or a session answer, which show nothing; `archived`: a read answering ARCHIVED (stored, or the agreement
 * ended), one sentence and nothing else; `ready`: the effective state, the open pause and takedown with their private
 * notes as text, the revision numbers the reinstatement dialog links to, and the hints of what the viewer may do. The
 * hints are hints: the server decides every command.
 */
export type StopModel =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "error" }
  | { kind: "archived" }
  | {
      kind: "ready";
      state: StateCode;
      /** The data version every command sends back (listing BR-3). */
      dataVersion: number;
      sentenceKey: ListingKey | null;
      pause: { reasonKey: ListingKey; note: string; pausedAt: string } | null;
      takedown: { reasonKey: ListingKey; note: string; takenDownAt: string; returnKey: ListingKey } | null;
      liveRevisionNo: number | null;
      approvedRevisionNo: number | null;
      mayPause: boolean;
      mayResume: boolean;
      mayTakeDown: boolean;
      mayReinstate: boolean;
      /** Why the viewer may not reinstate, in the read's order; empty unless the listing is urgently unpublished. */
      notEligibleKeys: ListingKey[];
    };

/** The section's model from the controls read; null while it has not answered. */
export function stopModel(result: ApiResult<ListingStops> | null): StopModel {
  if (result === null) return { kind: "loading" };
  if (result.ok) {
    const stops = result.data;
    if (stops.state === "ARCHIVED") return { kind: "archived" };
    const { pause, takedown } = stops;
    return {
      kind: "ready",
      state: stops.state,
      dataVersion: stops.dataVersion,
      sentenceKey: Object.hasOwn(STATE_SENTENCES, stops.state) ? STATE_SENTENCES[stops.state] : "stops.unknown",
      pause: pause === null ? null : { reasonKey: pauseReasonKey(pause.reasonGroup), note: pause.note, pausedAt: pause.pausedAt },
      takedown:
        takedown === null
          ? null
          : {
              reasonKey: takedownReasonKey(takedown.reasonGroup),
              note: takedown.note,
              takenDownAt: takedown.takenDownAt,
              returnKey: returnStateKey(takedown.stateBefore),
            },
      liveRevisionNo: stops.liveRevisionNo,
      approvedRevisionNo: stops.approvedRevisionNo,
      mayPause: stops.viewerMayPause,
      mayResume: stops.viewerMayResume,
      mayTakeDown: stops.viewerMayTakeDown,
      mayReinstate: stops.viewerMayReinstate,
      notEligibleKeys: stops.reinstateNotEligibleReasons.map(notEligibleKey),
    };
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "none" };
    case "network":
      return { kind: "error" };
    case "http":
      return result.status === 404 ? { kind: "none" } : { kind: "error" };
  }
}

/**
 * Whether the dialog of a command nobody knows the outcome of still stands on the controls read since (SV-523): what it
 * asks for can still be done. A listing that may no longer be reinstated by the viewer keeps that dialog (SV-342); one
 * unpublished again since does not, as its facts are another takedown's.
 */
export function dialogStands(before: StopModel, model: StopModel, dialog: "pause" | "takedown" | "reinstate"): boolean {
  if (model.kind !== "ready") return false;
  if (dialog === "reinstate") {
    return model.takedown !== null && before.kind === "ready" && before.takedown?.takenDownAt === model.takedown.takenDownAt;
  }
  return dialog === "pause" ? model.mayPause : model.mayTakeDown;
}
