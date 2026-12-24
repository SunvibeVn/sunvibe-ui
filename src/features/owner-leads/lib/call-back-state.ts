import { localInputToInstant } from "@/features/lead-shared";
import { readFormDraft, writeFormDraft } from "@/features/lead-shared/client";
import { instantToLocalInput } from "@/lib/format/vietnam-time";

import type { AddNoteInput } from "../services/owner-leads-api";

// The rules of the field "Call back" of a new History entry (acquisition-owner-lead-queue-ui DS-D3 to DS-D5). All pure:
// instants are the ISO texts of the API, `now` is in milliseconds.

/** The lead's call-back as the row sees it: its time as the API gave it, and whether the person holds the lead. */
export type CallBackLead = { at: string | undefined; mine: boolean };

export type CallBackField = {
  /** The `datetime-local` value the field shows, in Vietnam time; "" is an empty field. */
  value: string;
  /** The call-back that ends with Save because it is overdue; null when none does. */
  ends: string | null;
  /** The call-back the lead has now, which a kept new time may replace; null when nothing is replaced. */
  replaces: string | null;
};

export type CallBackToSend =
  /** `nextAction` "" and no ended time: the lead keeps what it has. */
  | { kind: "send"; nextAction: string; completedNextActionAt?: string }
  | { kind: "refused"; problem: "past" };

const NO_CHOICE = { value: "", chosen: false };
/** The tag of a choice made while the lead had no call-back. */
const NO_TIME = "none";

export function isOverdue(at: string | undefined, now: number): boolean {
  return at !== undefined && Date.parse(at) <= now;
}

/** The same moment, however it is written; two absent times are the same. */
export function sameInstant(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return Date.parse(a) === Date.parse(b);
}

/** What the person chose for the call-back `at`; undefined without a choice, also when it was made for another time. */
export function readChoice(draft: string, at: string | undefined): string | undefined {
  const { value, chosen } = readFormDraft(draft, NO_CHOICE, at ?? NO_TIME);
  return chosen ? value : undefined;
}

/** The draft of a choice, bound to the call-back it was made for; "" when the field shows that value by itself. */
export function writeChoice(value: string, lead: CallBackLead, now: number): string {
  if (value === callBackField(lead, undefined, null, now).value) return "";
  return writeFormDraft({ value, chosen: true }, NO_CHOICE, lead.at ?? NO_TIME);
}

/**
 * What the field shows. By itself it holds the lead's call-back; an overdue one of the person's own lead leaves it
 * empty, because saving ends it (DS-D3). An entry that went out and has no answer yet (`kept`) shows what it sent,
 * whatever the clock says and the lead has by now (DS-D4b).
 */
export function callBackField(
  lead: CallBackLead,
  choice: string | undefined,
  kept: AddNoteInput | null,
  now: number,
): CallBackField {
  const { at } = lead;
  const leadsValue = at === undefined ? "" : instantToLocalInput(at);
  const due = at !== undefined && lead.mine && isOverdue(at, now) ? at : null;
  if (kept !== null) {
    if (kept.nextActionAt !== undefined) {
      const replaces = at !== undefined && !sameInstant(at, kept.nextActionAt) ? at : null;
      return { value: instantToLocalInput(kept.nextActionAt), ends: null, replaces };
    }
    if (kept.completedNextActionAt !== undefined) {
      // It ends the time it was sent for: another one the lead has by now stays, overdue or not.
      return { value: "", ends: sameInstant(at, kept.completedNextActionAt) ? due : null, replaces: null };
    }
    return { value: leadsValue, ends: null, replaces: null };
  }
  const value = choice ?? (due === null ? leadsValue : "");
  return { value, ends: value === "" ? due : null, replaces: null };
}

/**
 * What Save sends for the value the field shows. An ended time goes out as the text the API gave: `Date` cuts it to
 * milliseconds, and the server compares to the microsecond (DS-D4). A value that is no time is left to the flows.
 */
export function callBackToSend(lead: CallBackLead, value: string, now: number): CallBackToSend {
  const { at } = lead;
  if (value === (at === undefined ? "" : instantToLocalInput(at))) return { kind: "send", nextAction: "" };
  if (value === "") return { kind: "send", nextAction: "", completedNextActionAt: at };
  if (isOverdue(instantOf(value), now)) return { kind: "refused", problem: "past" };
  return { kind: "send", nextAction: value };
}

function instantOf(value: string): string | undefined {
  try {
    return localInputToInstant(value);
  } catch {
    return undefined;
  }
}

/**
 * The choice an edited entry goes on with, so that its field stays as it was shown (DS-D4b). An ended time counts only
 * while the lead still has it (DS-D4). For an entry without a call-back the lead's own time is written out: a changed
 * text does not end a call-back that became overdue meanwhile.
 */
export function choiceAfterEdit(kept: AddNoteInput, lead: CallBackLead): string | undefined {
  if (kept.nextActionAt !== undefined) return instantToLocalInput(kept.nextActionAt);
  if (kept.completedNextActionAt !== undefined) return sameInstant(kept.completedNextActionAt, lead.at) ? "" : undefined;
  return lead.at === undefined ? undefined : instantToLocalInput(lead.at);
}
