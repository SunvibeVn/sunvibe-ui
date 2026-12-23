"use client";

import { useEffect, useState } from "react";
import type { LeadDetail } from "@/features/lead-shared";
import { tabDrafts, useDraft } from "@/features/lead-shared/client";

import {
  type CallBackField,
  callBackField,
  type CallBackLead,
  type CallBackToSend,
  callBackToSend,
  choiceAfterEdit,
  readChoice,
  writeChoice,
} from "../lib/call-back-state";
import { keptNote } from "../lib/note-flow";
import { createNoteKeys } from "../lib/note-key-state";
import type { AddNoteInput } from "../services/owner-leads-api";

/** A browser timer longer than 2^31 ms fires at once, so a far call-back is waited for in steps. */
const LONGEST_WAIT_MS = 60 * 60 * 1000;
/** Behind the moment itself, so that the clock read then is never a little before it. */
const MARGIN_MS = 50;

/**
 * The clock of the row: the time read last. It is read again when the call-back `at` passes, and when the page is in
 * sight again, because timers stand still while a machine sleeps.
 */
function useRowClock(at: string | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const due = at === undefined ? Number.NaN : Date.parse(at);
    if (!(due > now)) return;
    // `now` may be old by now (a reload just brought this time): the wait counts from the clock.
    const wait = Math.min(Math.max(due - Date.now(), 0), LONGEST_WAIT_MS) + MARGIN_MS;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [at, now]);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  return now;
}

export type CallBack = {
  /** The entry that went out and has no answer yet, while it is in effect: Save sends it again exactly so (DS-D4b). */
  kept: AddNoteInput | null;
  field: CallBackField;
  /** The person set or emptied the field: another entry than the one that went out. */
  choose(value: string): void;
  /** Before the text of a kept entry changes: the field goes on with what it shows. */
  keepShown(): void;
  /** What Save sends for the field as it is shown. */
  toSend(): CallBackToSend;
  /** The choice as it is kept now, to pass to `clear` when the answer comes. */
  sent(): string;
  /** Forgets the choice that was sent; one made since stays. */
  clear(sent: string): void;
};

type CallBackOptions = {
  userId: string;
  leadId: string;
  lead: LeadDetail;
  /** The text the row shows. A kept entry is in effect only under its own text: the row shows what goes out. */
  activity: string;
  /** STATUS keeps the status: only then is a kept entry in effect. With another status it stays aside, untouched. */
  keeping: boolean;
};

/**
 * The call-back of the new History entry (acquisition-owner-lead-queue-ui DS-D3 to DS-D5): the rules of
 * `call-back-state.ts` over the drafts of the tab and the clock.
 */
export function useCallBack({ userId, leadId, lead, activity, keeping }: CallBackOptions): CallBack {
  const [draft, setDraft, clearDraft] = useDraft({ userId, leadId, form: "entryCallBack" });
  // Followed as a draft, so the row is drawn again when the key goes.
  const [keyDraft] = useDraft({ userId, leadId, form: "noteKey" });
  const noteKeys = createNoteKeys(tabDrafts, { userId, leadId });
  const held = keeping && keyDraft !== "" ? keptNote(noteKeys) : null;
  // A late answer of a status change can take the text away and leave the key (SV-245).
  const kept = held !== null && held.note === activity.trim() ? held : null;

  const at = lead.nextActionAt ?? undefined;
  const now = useRowClock(at);
  const own: CallBackLead = { at, mine: lead.assignedUserId === userId };
  const field = callBackField(own, readChoice(draft, at), kept, now);

  return {
    kept,
    field,
    choose(value) {
      noteKeys.drop();
      setDraft(writeChoice(value, own, now));
    },
    keepShown() {
      if (kept === null) return;
      const choice = choiceAfterEdit(kept, own);
      setDraft(choice === undefined ? "" : writeChoice(choice, own, now));
    },
    // The clock of the row decides what ends, so that Save does what the row says; a new time is checked at this moment.
    toSend: () => callBackToSend(own, field.value, Date.now()),
    sent: () => draft,
    clear: (sent) => clearDraft(sent),
  };
}
