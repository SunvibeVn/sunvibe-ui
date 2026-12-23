import { describe, expect, it } from "vitest";
import { createTabMemory } from "@/features/lead-shared/client";

import { createNoteKeys } from "./note-key-state";

const OWNER = { userId: "U1", leadId: "L1" };

function keysIn(memory = createTabMemory()) {
  let made = 0;
  const newKey = () => `key-${(made += 1)}`;
  const of = (owner = OWNER) => createNoteKeys(memory.drafts, owner, newKey);
  return { memory, of };
}

describe("the Idempotency-Key of a note (SV-245)", () => {
  it("is the same for every sending of the same text, also after the form was drawn again", () => {
    const { of } = keysIn();
    const first = of().keyFor("called, no answer");
    expect(of().keyFor("called, no answer")).toBe(first);
    expect(of().keyFor("called, no answer")).toBe(first);
  });

  it("is new when the text changes", () => {
    const { of } = keysIn();
    const first = of().keyFor("called");
    expect(of().keyFor("called twice")).not.toBe(first);
  });

  it("is new after the note was saved, for the same text too", () => {
    const { of } = keysIn();
    const first = of().keyFor("called, no answer");
    of().drop();
    expect(of().keyFor("called, no answer")).not.toBe(first);
  });

  it("stays when the answer that ends another sending comes late", () => {
    const { of } = keysIn();
    const first = of().keyFor("called");
    expect(of().held()).toBe(first);
    const second = of().keyFor("called twice");
    of().drop(first);
    expect(of().held()).toBe(second);
    of().drop(second);
    expect(of().held()).toBeUndefined();
  });

  it("belongs to one lead and one person", () => {
    const { of } = keysIn();
    const first = of().keyFor("called");
    expect(of({ ...OWNER, leadId: "L2" }).keyFor("called")).not.toBe(first);
    expect(of({ ...OWNER, userId: "U2" }).keyFor("called")).not.toBe(first);
    expect(of().keyFor("called")).toBe(first);
  });

  it("goes with the drafts on a sign-out, the kept text included", () => {
    const { memory, of } = keysIn();
    memory.guard.observe({ status: "signed-in", user: { userId: "U1" } });
    const first = of().keyFor("called");
    memory.guard.observe({ status: "signed-out", user: null });
    expect(memory.drafts.get({ ...OWNER, form: "noteKey" })).toBeUndefined();
    expect(of().keyFor("called")).not.toBe(first);
  });

  it("makes a key the API accepts", () => {
    expect(createNoteKeys(createTabMemory().drafts, OWNER).keyFor("called")).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
});

describe("the entry that went out, kept with its key (acquisition-owner-lead-queue-ui DS-D4b)", () => {
  const BODY = JSON.stringify({ note: "called", completedNextActionAt: "2026-12-24T02:00:00.123456Z" });

  it("sent_afterASending_givesTheSameTextBack", () => {
    const { of } = keysIn();
    expect(of().sent()).toBeUndefined();
    of().keyFor(BODY);
    expect(of().sent()).toBe(BODY);
    expect(of({ ...OWNER, leadId: "L2" }).sent()).toBeUndefined();
  });

  it("sent_afterDrop_isGone", () => {
    const { of } = keysIn();
    of().keyFor(BODY);
    of().drop();
    expect(of().sent()).toBeUndefined();
  });

  it("sent_afterALateDropOfAnotherKey_stays", () => {
    const { of } = keysIn();
    const first = of().keyFor("called");
    of().keyFor(BODY);
    of().drop(first);
    expect(of().sent()).toBe(BODY);
  });

  it("sent_signOut_isGone", () => {
    const { memory, of } = keysIn();
    memory.guard.observe({ status: "signed-in", user: { userId: "U1" } });
    of().keyFor(BODY);
    memory.guard.observe({ status: "signed-out", user: null });
    expect(of().sent()).toBeUndefined();
  });
});
