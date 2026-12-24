import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import { createTabMemory } from "@/features/lead-shared/client";
import type { FieldError } from "@/lib/api";

import type { LeadNoteResult } from "../types";
import { keptNote, submitNote, type NoteFlowDeps } from "./note-flow";
import { createNoteKeys } from "./note-key-state";

const http = (status: number, code?: string, fieldErrors: FieldError[] = [], correlationId?: string): ApiResult<LeadNoteResult> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors,
  correlationId,
});

const created: LeadNoteResult = { activity: { type: "NOTE_ADDED", note: "x" }, lead: { id: "L1", version: 2, lastActivityAt: "2026-10-20T03:00:00Z" } };

function deps(reply: ApiResult<LeadNoteResult>) {
  const calls: { leadId: string; input: unknown }[] = [];
  const flowDeps: NoteFlowDeps = {
    addNote: async (leadId, input) => {
      calls.push({ leadId, input });
      return reply;
    },
    keys: { keyFor: () => "key-0001", drop: () => undefined },
  };
  return { calls, flowDeps };
}

const ok = { ok: true, data: created, status: 201, replayed: false } as const;

describe("submitNote (US-5, C-36, W11-31, W11-36)", () => {
  it("sends the trimmed note without nextActionAt when the field is empty (keeps the current one)", async () => {
    const { calls, flowDeps } = deps(ok);
    const outcome = await submitNote({ leadId: "L1", note: "  Gọi lại  ", nextAction: "" }, flowDeps);
    expect(outcome).toEqual({ kind: "saved", result: created });
    expect(calls).toEqual([{ leadId: "L1", input: { note: "Gọi lại" } }]);
  });

  it("reads the next action as Vietnam time and sends it as an instant", async () => {
    const { calls, flowDeps } = deps(ok);
    await submitNote({ leadId: "L1", note: "a", nextAction: "2026-10-18T09:05" }, flowDeps);
    expect(calls[0].input).toEqual({ note: "a", nextActionAt: "2026-10-18T02:05:00.000Z" });
  });

  it("checks before any call: blank or too long note, impossible next action", async () => {
    const { calls, flowDeps } = deps(ok);
    expect(await submitNote({ leadId: "L1", note: "  ", nextAction: "" }, flowDeps)).toEqual({
      kind: "invalid",
      note: "required",
    });
    expect(await submitNote({ leadId: "L1", note: "a".repeat(2001), nextAction: "" }, flowDeps)).toEqual({
      kind: "invalid",
      note: "tooLong",
    });
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "2026-02-31T10:00" }, flowDeps)).toEqual({
      kind: "invalid",
      nextAction: "invalid",
    });
    expect(await submitNote({ leadId: "L1", note: "", nextAction: "nope" }, flowDeps)).toEqual({
      kind: "invalid",
      note: "required",
      nextAction: "invalid",
    });
    expect(calls).toHaveLength(0);
  });

  it("409 INVALID_STATE_TRANSITION means the lead was closed meanwhile (text stays, W11-36)", async () => {
    const { flowDeps } = deps(http(409, "INVALID_STATE_TRANSITION", [], "c-1"));
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "" }, flowDeps)).toEqual({
      kind: "closed",
      correlationId: "c-1",
    });
  });

  it("any other 409 is a concurrent change (draft kept)", async () => {
    const { flowDeps } = deps(http(409, "CONCURRENT_MODIFICATION"));
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "2026-10-18T09:05" }, flowDeps)).toEqual({ kind: "stale" });
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps(http(409, "OTHER")).flowDeps)).toEqual({ kind: "stale" });
  });

  it("404 means the lead is gone for this user (C-37)", async () => {
    expect((await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps(http(404)).flowDeps)).kind).toBe("gone");
  });

  it("403 is the forbidden notice in place, with the support code (CR-9, spec 5.2)", async () => {
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps(http(403, undefined, [], "c-3")).flowDeps)).toEqual({
      kind: "forbidden",
      correlationId: "c-3",
    });
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps(http(403)).flowDeps)).toEqual({
      kind: "forbidden",
    });
  });

  it("400 names the fields the server rejected", async () => {
    const { flowDeps } = deps(
      http(400, "VALIDATION_FAILED", [
        { field: "nextActionAt", message: "bad" },
        { field: "note", message: "bad" },
      ]),
    );
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "" }, flowDeps)).toEqual({
      kind: "rejected",
      note: true,
      nextAction: true,
    });
    const general = deps(http(400, "VALIDATION_FAILED", [{ field: "other", message: "x" }]));
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "" }, general.flowDeps)).toEqual({
      kind: "rejected",
    });
  });

  it("network, 5xx, 429 and an unavailable session are failures that keep the draft", async () => {
    expect(
      await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps({ ok: false, kind: "network" }).flowDeps),
    ).toEqual({ kind: "failed" });
    expect(
      await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps(http(503, undefined, [], "c-9")).flowDeps),
    ).toEqual({ kind: "failed", correlationId: "c-9" });
    expect(
      await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps({ ok: false, kind: "unavailable" }).flowDeps),
    ).toEqual({ kind: "failed" });
    expect(
      await submitNote({ leadId: "L1", note: "a", nextAction: "" }, deps({ ok: false, kind: "signed-out" }).flowDeps),
    ).toEqual({ kind: "failed" });
  });
});

/** A server that keeps notes by key as the API does; `lost` saves the next note and loses its answer. */
function noteServer() {
  const saved = new Map<string, string>();
  const sent: string[] = [];
  const state: { next: ApiResult<LeadNoteResult> | "lost" | null } = { next: null };
  let made = 0;
  const { drafts } = createTabMemory();
  const flowDeps: NoteFlowDeps = {
    addNote: async (_leadId, { note }, key) => {
      sent.push(key);
      const { next } = state;
      state.next = null;
      if (next !== null && next !== "lost") return next;
      const replayed = saved.has(key);
      if (!replayed) saved.set(key, note);
      return next === "lost" ? { ok: false, kind: "network" } : { ok: true, data: created, status: 201, replayed };
    },
    keys: createNoteKeys(drafts, { userId: "U1", leadId: "L1" }, () => `key-${(made += 1)}`),
  };
  const send = (note: string) => submitNote({ leadId: "L1", note, nextAction: "" }, flowDeps);
  return { saved, sent, state, send };
}

describe("submitNote, a note sent again (SV-245)", () => {
  it("saves one note when the answer was lost and the person tries again", async () => {
    const server = noteServer();
    server.state.next = "lost";
    expect(await server.send("called, no answer")).toEqual({ kind: "failed" });
    expect(await server.send("called, no answer")).toEqual({ kind: "saved", result: created, replayed: true });
    expect([...server.saved.values()]).toEqual(["called, no answer"]);
  });

  it("takes a text that differs only in the blanks around it as the same note", async () => {
    const server = noteServer();
    server.state.next = "lost";
    await server.send("called");
    await server.send(" called ");
    expect(server.saved.size).toBe(1);
  });

  it("saves the same text twice when the first one was saved: the person means a second note", async () => {
    const server = noteServer();
    await server.send("called, no answer");
    await server.send("called, no answer");
    expect([...server.saved.values()]).toEqual(["called, no answer", "called, no answer"]);
  });

  it("sends a changed text under a new key", async () => {
    const server = noteServer();
    server.state.next = "lost";
    await server.send("called");
    expect((await server.send("called twice")).kind).toBe("saved");
    expect([...server.saved.values()]).toEqual(["called", "called twice"]);
  });

  it.each([
    ["network", { ok: false, kind: "network" }],
    ["503", http(503)],
    ["429", http(429)],
    ["signed out", { ok: false, kind: "signed-out" }],
    ["the earlier sending still runs", http(409, "CONCURRENT_MODIFICATION")],
    ["the lead was closed", http(409, "INVALID_STATE_TRANSITION")],
    ["404", http(404)],
    ["400", http(400, "VALIDATION_FAILED")],
  ] as const)("keeps the key after: %s", async (_name, answer) => {
    const server = noteServer();
    server.state.next = answer;
    await server.send("a");
    await server.send("a");
    expect(server.sent).toEqual(["key-1", "key-1"]);
  });

  it("a key the server knows from another note: nothing was saved, the next sending has a new key", async () => {
    const server = noteServer();
    server.state.next = http(409, "IDEMPOTENCY_KEY_REUSED", [], "c-7");
    expect(await server.send("a")).toEqual({ kind: "key-refused", correlationId: "c-7" });
    expect((await server.send("a")).kind).toBe("saved");
    expect(server.sent).toEqual(["key-1", "key-2"]);
  });

  it("says apart that the earlier sending still runs: nobody else changed the lead", async () => {
    const server = noteServer();
    server.state.next = http(409, "CONCURRENT_MODIFICATION", [], "c-8");
    expect(await server.send("a")).toEqual({ kind: "still-saving", correlationId: "c-8" });
  });
});

describe("submitNote, a late answer", () => {
  it.each([
    ["saved", { ok: true, data: created, status: 201, replayed: false }],
    ["refused its key", http(409, "IDEMPOTENCY_KEY_REUSED")],
  ] as const)("leaves the key of the note written since: the first one was %s", async (_name, answer) => {
    const { drafts } = createTabMemory();
    let made = 0;
    const keys = createNoteKeys(drafts, { userId: "U1", leadId: "L1" }, () => `key-${(made += 1)}`);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = submitNote({ leadId: "L1", note: "a", nextAction: "" }, { addNote: () => gate.then(() => answer), keys });
    // The page was left and opened again: the next note goes out before the answer of the first.
    await submitNote({ leadId: "L1", note: "b", nextAction: "" }, { addNote: async () => ({ ok: false, kind: "network" }), keys });
    release();
    await first;
    expect(keys.held()).toBe("key-2");
  });
});

const ENDED = "2026-12-24T02:00:00.123456Z";

describe("submitNote, the call-back (acquisition-owner-lead-queue-ui DS-D4, DS-D4b)", () => {
  it("note_endedTime_isSentAlone", async () => {
    const { calls, flowDeps } = deps(ok);
    await submitNote({ leadId: "L1", note: " called ", nextAction: "", completedNextActionAt: ENDED }, flowDeps);
    expect(calls).toEqual([{ leadId: "L1", input: { note: "called", completedNextActionAt: ENDED } }]);
  });

  it("note_endedTime409_isStillSaving", async () => {
    const { flowDeps } = deps(http(409, "CONCURRENT_MODIFICATION"));
    const ended = { leadId: "L1", note: "a", nextAction: "", completedNextActionAt: ENDED };
    expect(await submitNote(ended, flowDeps)).toEqual({ kind: "still-saving" });
    const kept = { note: "a", completedNextActionAt: ENDED };
    expect(await submitNote({ leadId: "L1", kept }, flowDeps)).toEqual({ kind: "still-saving" });
  });

  it("note_newTime409_isStale", async () => {
    const { flowDeps } = deps(http(409, "CONCURRENT_MODIFICATION"));
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "2026-12-24T09:00" }, flowDeps)).toEqual({ kind: "stale" });
    const kept = { note: "a", nextActionAt: "2026-12-24T02:00:00.000Z" };
    expect(await submitNote({ leadId: "L1", kept }, flowDeps)).toEqual({ kind: "stale" });
  });

  it("note_kept_goesOutAgainWithItsKeyAndNoCheck", async () => {
    const { drafts } = createTabMemory();
    const sent: { body: unknown; key: string }[] = [];
    let made = 0;
    const keys = createNoteKeys(drafts, { userId: "U1", leadId: "L1" }, () => `key-${(made += 1)}`);
    let answer: ApiResult<LeadNoteResult> = { ok: false, kind: "network" };
    const flowDeps: NoteFlowDeps = {
      addNote: async (_leadId, body, key) => {
        sent.push({ body, key });
        return answer;
      },
      keys,
    };
    await submitNote({ leadId: "L1", note: "called", nextAction: "2020-01-01T09:00" }, flowDeps);
    const kept = keptNote(keys);
    expect(kept).toEqual({ note: "called", nextActionAt: "2020-01-01T02:00:00.000Z" });
    answer = ok;
    expect((await submitNote({ leadId: "L1", kept: kept! }, flowDeps)).kind).toBe("saved");
    expect(sent[1]).toEqual(sent[0]);
    expect(keptNote(keys)).toBeNull();
  });

  it("note_refusedEndedTime_namesTheCallBack", async () => {
    const { flowDeps } = deps(http(400, "VALIDATION_FAILED", [{ field: "completedNextActionAt", message: "bad" }], "c-4"));
    expect(await submitNote({ leadId: "L1", note: "a", nextAction: "", completedNextActionAt: ENDED }, flowDeps)).toEqual({
      kind: "rejected",
      nextAction: true,
      correlationId: "c-4",
    });
  });
});

describe("keptNote", () => {
  it.each([
    undefined,
    "called",
    "null",
    "[]",
    "7",
    "{}",
    '{"note":7}',
    '{"note":"a","nextActionAt":7}',
    '{"note":"a","completedNextActionAt":null}',
  ])("keptNote_unreadableText_isNone: %s", (text) => {
    expect(keptNote({ sent: () => text })).toBeNull();
  });
});
