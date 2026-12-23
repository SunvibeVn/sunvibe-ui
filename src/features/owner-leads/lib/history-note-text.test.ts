import { describe, expect, it } from "vitest";

import { historyNoteText } from "./history-note-text";

const closed = { status: "REJECTED", closeReason: "Sold" } as const;
const change = { type: "STATUS_CHANGED", note: null, toStatus: "REJECTED" } as const;

describe("historyNoteText (US-6 AC-2, SV-007)", () => {
  it("gives the change that closed the lead the reason of the lead", () => {
    expect(historyNoteText(change, closed)).toBe("Sold");
    expect(historyNoteText({ ...change, toStatus: "DUPLICATE" }, { status: "DUPLICATE", closeReason: "Same house" })).toBe("Same house");
  });

  it("keeps the entry's own note", () => {
    expect(historyNoteText({ ...change, note: "called first" }, closed)).toBe("called first");
    expect(historyNoteText({ type: "NOTE_ADDED", note: "called", toStatus: null }, closed)).toBe("called");
  });

  it("gives no other entry the reason", () => {
    // An earlier change, a change to another closed status, and a survey that closed the lead (`survey BR-4`).
    expect(historyNoteText({ ...change, toStatus: "ON_HOLD" }, closed)).toBeNull();
    expect(historyNoteText({ ...change, toStatus: "WITHDRAWN" }, closed)).toBeNull();
    expect(historyNoteText({ ...change, type: "CHECKLIST_REVIEWED" }, closed)).toBeNull();
    expect(historyNoteText({ type: "NOTE_ADDED", note: null, toStatus: null }, closed)).toBeNull();
  });

  it("gives nothing while the lead read before the close is still on screen, or without a reason", () => {
    expect(historyNoteText(change, { status: "ON_HOLD", closeReason: null })).toBeNull();
    expect(historyNoteText(change, { status: "REJECTED" })).toBeNull();
    expect(historyNoteText({ ...change, toStatus: "ON_HOLD" }, { status: "ON_HOLD", closeReason: "left over" })).toBeNull();
  });
});
