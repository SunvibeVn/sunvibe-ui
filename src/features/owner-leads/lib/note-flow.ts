import type { ApiResult } from "@/features/auth/client";
import { type BusyWait, localInputToInstant } from "@/features/lead-shared";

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
   * 409 `CONCURRENT_MODIFICATION` of a note without a new next action: the earlier sending of this note is still running
   * (SV-245), also when it ends one. Reload, keep the draft and its key: the next sending gets that note back.
   */
  | { kind: "still-saving"; correlationId?: string }
  /** 409 `IDEMPOTENCY_KEY_REUSED`: nothing was saved; the key is dropped, so the next sending has a new one. */
  | { kind: "key-refused"; correlationId?: string }
  /** Any other 409 (`CONCURRENT_MODIFICATION` with a new next action): reload, keep the draft and its key. */
  | { kind: "stale"; correlationId?: string }
  /** 404: the lead is gone for this user; back to the list with the notice (C-37). */
  | { kind: "gone" }
  /** 403: the forbidden notice in place (spec 5.2, E-2); the text stays in the draft. */
  | { kind: "forbidden"; correlationId?: string }
  /** 400: the server rejected these fields (none named: a general message). */
  | { kind: "rejected"; note?: true; nextAction?: true; correlationId?: string }
  /** Network, 5xx, 429, unavailable or signed-out session, anything else: message with retry, draft kept. */
  | { kind: "failed"; busy?: BusyWait; correlationId?: string };

type NewNote = {
  leadId: string;
  note: string;
  /** `datetime-local` value, read as Vietnam time; empty means "keep the current one" and is not sent. */
  nextAction: string;
  /** The call-back this note ends, as the text the API gave; never together with `nextAction`. */
  completedNextActionAt?: string;
};
/** An entry that went out before and has no answer yet (`keptNote`). */
type KeptNote = { leadId: string; kept: AddNoteInput };

/**
 * The entry that went out under the key kept now, to send it again exactly so (acquisition-owner-lead-queue-ui DS-D4b);
 * null without one, or when the kept text is no such entry.
 */
export function keptNote(keys: Pick<NoteKeys, "sent">): AddNoteInput | null {
  let body: unknown;
  try {
    body = JSON.parse(keys.sent() ?? "null");
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const { note, nextActionAt, completedNextActionAt } = body as Record<string, unknown>;
  const timeOrNone = (value: unknown) => value === undefined || typeof value === "string";
  if (typeof note !== "string" || !timeOrNone(nextActionAt) || !timeOrNone(completedNextActionAt)) return null;
  return body as AddNoteInput;
}

function checkNote(input: NewNote): AddNoteInput | Extract<NoteOutcome, { kind: "invalid" }> {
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
  return {
    note: input.note.trim(),
    ...(nextActionAt !== undefined && { nextActionAt }),
    ...(input.completedNextActionAt !== undefined && { completedNextActionAt: input.completedNextActionAt }),
  };
}

/**
 * Checks and sends one note. The same note goes out under the same key until it is saved, whatever the answer was, so
 * a retry after a lost answer adds no second entry (SV-245). A kept entry goes out as it is, without a check: it was
 * right when it was sent first (DS-D4b). Never throws.
 */
export async function submitNote(input: NewNote | KeptNote, deps: NoteFlowDeps): Promise<NoteOutcome> {
  const body = "kept" in input ? input.kept : checkNote(input);
  if ("kind" in body) return body;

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
      if (code === "CONCURRENT_MODIFICATION" && body.nextActionAt === undefined) {
        return withCorrelation({ kind: "still-saving" }, correlationId);
      }
      return withCorrelation({ kind: "stale" }, correlationId);
    case "validation": {
      const fields = error.fieldErrors ?? {};
      return withCorrelation(
        {
          kind: "rejected",
          ...(Object.hasOwn(fields, "note") && { note: true as const }),
          ...((Object.hasOwn(fields, "nextActionAt") || Object.hasOwn(fields, "completedNextActionAt")) && {
            nextAction: true as const,
          }),
        },
        correlationId,
      );
    }
    default:
      return withCorrelation({ kind: "failed", ...(error?.busy && { busy: error.busy }) }, correlationId);
  }
}
