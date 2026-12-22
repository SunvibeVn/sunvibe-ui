import type { ApiResult } from "@/features/auth/client";
import { localInputToInstant } from "@/features/lead-shared";

import { addNote, type AddNoteInput } from "../services/owner-leads-api";
import type { LeadNoteResult } from "../types";

import { toLeadUiError, withCorrelation } from "./lead-ui-error";
import type { NoteKeys } from "./note-key-state";
import { noteProblem, type NoteProblem } from "./note-length";

export type NoteFlowDeps = {
  addNote?: (leadId: string, input: AddNoteInput, idempotencyKey: string) => Promise<ApiResult<LeadNoteResult>>;
  /** The Idempotency-Key of the note, kept with its draft. */
  keys: Pick<NoteKeys, "keyFor" | "drop">;
};

/** What happened to a submitted note; the form maps each kind to a message and an action (spec 5.2). */
export type NoteOutcome =
  /** Checked here, nothing was sent. */
  | { kind: "invalid"; note?: NoteProblem; nextAction?: "invalid" }
  /** 201: the page takes `result` (C-36). `replayed`: an earlier sending had saved it; the lead may have moved on since. */
  | { kind: "saved"; result: LeadNoteResult; replayed?: true }
  /** 409 `INVALID_STATE_TRANSITION`: the lead was closed meanwhile; reload, keep the text (W11-36). */
  | { kind: "closed"; correlationId?: string }
  /**
   * 409 `CONCURRENT_MODIFICATION` of a note without a next action: the earlier sending of this note is still running
   * (SV-245). Reload, keep the draft and its key: the next sending gets that note back.
   */
  | { kind: "still-saving"; correlationId?: string }
  /** 409 `IDEMPOTENCY_KEY_REUSED`: nothing was saved; the key is dropped, so the next sending has a new one. */
  | { kind: "key-refused"; correlationId?: string }
  /** Any other 409 (`CONCURRENT_MODIFICATION` with a next action): reload, keep the draft. */
  | { kind: "stale"; correlationId?: string }
  /** 404: the lead is gone for this user; back to the list with the notice (C-37). */
  | { kind: "gone" }
  /** 403: the forbidden notice in place (spec 5.2, E-2); the text stays in the draft. */
  | { kind: "forbidden"; correlationId?: string }
  /** 400: the server rejected these fields (none named: a general message). */
  | { kind: "rejected"; note?: true; nextAction?: true; correlationId?: string }
  /** Network, 5xx, 429, unavailable or signed-out session, anything else: message with retry, draft kept. */
  | { kind: "failed"; correlationId?: string };

type Input = { leadId: string; note: string; nextAction: string };

/**
 * Checks and sends one note. The next action is the `datetime-local` value (Vietnam time); empty means "keep the
 * current one" and is not sent. The same note goes out under the same key until it is saved, whatever the answer was, so
 * a retry after a lost answer adds no second entry (SV-245). Never throws.
 */
export async function submitNote(input: Input, deps: NoteFlowDeps): Promise<NoteOutcome> {
  const noteError = noteProblem(input.note);
  let nextActionAt: string | undefined;
  let nextActionError = false;
  if (input.nextAction !== "") {
    try {
      nextActionAt = localInputToInstant(input.nextAction);
    } catch {
      nextActionError = true;
    }
  }
  if (noteError !== null || nextActionError) {
    return {
      kind: "invalid",
      ...(noteError !== null && { note: noteError }),
      ...(nextActionError && { nextAction: "invalid" as const }),
    };
  }

  const body: AddNoteInput = { note: input.note.trim() };
  if (nextActionAt !== undefined) body.nextActionAt = nextActionAt;

  const key = deps.keys.keyFor(JSON.stringify(body));
  const result = await (deps.addNote ?? addNote)(input.leadId, body, key);
  const error = toLeadUiError(result);
  if (error === null && result.ok) {
    deps.keys.drop(key);
    return { kind: "saved", result: result.data, ...(result.replayed && { replayed: true as const }) };
  }

  const correlationId = error?.correlationId;
  const code = !result.ok && result.kind === "http" ? result.code : undefined;
  switch (error?.kind) {
    case "not-found":
      return { kind: "gone" };
    case "forbidden":
      return withCorrelation({ kind: "forbidden" }, correlationId);
    case "invalid-transition":
      return withCorrelation({ kind: "closed" }, correlationId);
    case "stale":
      if (code === "IDEMPOTENCY_KEY_REUSED") {
        deps.keys.drop(key);
        return withCorrelation({ kind: "key-refused" }, correlationId);
      }
      if (code === "CONCURRENT_MODIFICATION" && nextActionAt === undefined) {
        return withCorrelation({ kind: "still-saving" }, correlationId);
      }
      return withCorrelation({ kind: "stale" }, correlationId);
    case "validation": {
      const fields = error.fieldErrors ?? {};
      return withCorrelation(
        {
          kind: "rejected",
          ...(Object.hasOwn(fields, "note") && { note: true as const }),
          ...(Object.hasOwn(fields, "nextActionAt") && { nextAction: true as const }),
        },
        correlationId,
      );
    }
    default:
      return withCorrelation({ kind: "failed" }, correlationId);
  }
}
