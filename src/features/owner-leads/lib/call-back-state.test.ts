import { describe, expect, it } from "vitest";

import {
  callBackField,
  type CallBackLead,
  callBackToSend,
  choiceAfterEdit,
  isOverdue,
  readChoice,
  sameInstant,
  writeChoice,
} from "./call-back-state";

/** 09:00 and 15:00 in Vietnam on 24/12/2026. */
const T1 = "2026-12-24T02:00:00Z";
const T2 = "2026-12-24T08:00:00Z";
const T1_FIELD = "2026-12-24T09:00";
const T2_FIELD = "2026-12-24T15:00";
/** 08:55, 09:00 and 09:05 in Vietnam. */
const BEFORE = Date.parse("2026-12-24T01:55:00Z");
const EXACTLY = Date.parse(T1);
const AFTER = Date.parse("2026-12-24T02:05:00Z");

const own = (at?: string): CallBackLead => ({ at, mine: true });
const others = (at?: string): CallBackLead => ({ at, mine: false });
/** What Save sends for the row as it stands. */
const send = (lead: CallBackLead, choice: string | undefined, now: number) =>
  callBackToSend(lead, callBackField(lead, choice, null, now).value, now);
/** The choice as the draft keeps it, read again for the time the lead has then. */
const chosen = (value: string, lead: CallBackLead, now: number, later: string | undefined = lead.at) =>
  readChoice(writeChoice(value, lead, now), later);

describe("the call-back of a lead (acquisition-owner-lead-queue-ui DS-D3)", () => {
  it("overdue_isNowOrEarlier", () => {
    expect(isOverdue(T1, BEFORE)).toBe(false);
    expect(isOverdue(T1, EXACTLY)).toBe(true);
    expect(isOverdue(T1, AFTER)).toBe(true);
    expect(isOverdue(undefined, AFTER)).toBe(false);
  });

  it("sameInstant_comparesTheMoment_notTheText", () => {
    expect(sameInstant("2026-12-24T02:00:00.000Z", T1)).toBe(true);
    expect(sameInstant(T1, T2)).toBe(false);
    expect(sameInstant(undefined, undefined)).toBe(true);
    expect(sameInstant(T1, undefined)).toBe(false);
    expect(sameInstant(undefined, T1)).toBe(false);
  });

  it.each([T1, "2026-12-24T02:00:41Z", "2026-12-24T02:00:41.123456Z"])(
    "field_noTouch_showsTheLeadsTime_andSendsNothing: %s",
    (at) => {
      expect(callBackField(own(at), undefined, null, BEFORE)).toEqual({ value: T1_FIELD, ends: null, replaces: null });
      expect(send(own(at), undefined, BEFORE)).toEqual({ kind: "send", nextAction: "" });
    },
  );

  it("field_leadWithoutATime_isEmpty_sendsNothing", () => {
    expect(callBackField(own(), undefined, null, AFTER)).toEqual({ value: "", ends: null, replaces: null });
    expect(send(own(), undefined, AFTER)).toEqual({ kind: "send", nextAction: "" });
  });

  it("field_ownOverdueLead_isEmpty_endsLine_sendsTheEndedTime", () => {
    expect(callBackField(own(T1), undefined, null, AFTER)).toEqual({ value: "", ends: T1, replaces: null });
    expect(send(own(T1), undefined, AFTER)).toEqual({ kind: "send", nextAction: "", completedNextActionAt: T1 });
  });

  it("field_overdueLeadOfSomeoneElse_isFilled_sendsNothing_emptiedEndsIt", () => {
    expect(callBackField(others(T1), undefined, null, AFTER)).toEqual({ value: T1_FIELD, ends: null, replaces: null });
    expect(send(others(T1), undefined, AFTER)).toEqual({ kind: "send", nextAction: "" });
    const emptied = chosen("", others(T1), AFTER);
    expect(emptied).toBe("");
    expect(send(others(T1), emptied, AFTER)).toEqual({ kind: "send", nextAction: "", completedNextActionAt: T1 });
  });

  it("field_timePassesUntouched_empties", () => {
    expect(callBackField(own(T1), undefined, null, BEFORE).value).toBe(T1_FIELD);
    expect(callBackField(own(T1), undefined, null, EXACTLY)).toEqual({ value: "", ends: T1, replaces: null });
    expect(callBackField(own(T1), undefined, null, AFTER)).toEqual({ value: "", ends: T1, replaces: null });
  });

  it("field_newTimeChosen_saysNoEnd_sendsIt", () => {
    const choice = chosen(T2_FIELD, own(T1), AFTER);
    expect(callBackField(own(T1), choice, null, AFTER)).toEqual({ value: T2_FIELD, ends: null, replaces: null });
    expect(send(own(T1), choice, AFTER)).toEqual({ kind: "send", nextAction: T2_FIELD });
  });

  it("endedTime_microseconds_sentAsTheApiGaveIt", () => {
    const at = "2026-12-23T02:00:00.123456Z";
    expect(send(own(at), undefined, AFTER)).toEqual({ kind: "send", nextAction: "", completedNextActionAt: at });
  });
});

describe("a choice that was not sent yet (DS-D4)", () => {
  it("choice_emptiedForT1_leadHasT2_showsT2_sendsNothing", () => {
    expect(chosen("", own(T1), BEFORE)).toBe("");
    const choice = chosen("", own(T1), BEFORE, T2);
    expect(choice).toBeUndefined();
    expect(callBackField(own(T2), choice, null, BEFORE).value).toBe(T2_FIELD);
    expect(send(own(T2), choice, BEFORE)).toEqual({ kind: "send", nextAction: "" });
  });

  it("choice_madeWithoutATime_leadGetsOne_isDropped", () => {
    expect(chosen(T2_FIELD, own(), BEFORE)).toBe(T2_FIELD);
    expect(chosen(T2_FIELD, own(), BEFORE, T1)).toBeUndefined();
  });

  it("choice_backToTheLeadsTime_leavesNoDraft", () => {
    expect(writeChoice(T2_FIELD, own(T1), BEFORE)).not.toBe("");
    expect(writeChoice("", own(T1), BEFORE)).not.toBe("");
    expect(writeChoice(T1_FIELD, own(T1), BEFORE)).toBe("");
    expect(writeChoice("", own(), BEFORE)).toBe("");
    expect(writeChoice("", own(T1), AFTER)).toBe("");
    expect(writeChoice(T1_FIELD, others(T1), AFTER)).toBe("");
  });

  it("choice_unreadableDraft_isNone", () => {
    expect(readChoice("", T1)).toBeUndefined();
    expect(readChoice("{", T1)).toBeUndefined();
  });

  it("toSend_newTimeNowOrEarlier_isPast", () => {
    expect(callBackToSend(own(), T1_FIELD, AFTER)).toEqual({ kind: "refused", problem: "past" });
    expect(callBackToSend(own(), T1_FIELD, EXACTLY)).toEqual({ kind: "refused", problem: "past" });
    expect(callBackToSend(own(T2), T1_FIELD, AFTER)).toEqual({ kind: "refused", problem: "past" });
    expect(callBackToSend(own(), T1_FIELD, BEFORE)).toEqual({ kind: "send", nextAction: T1_FIELD });
  });

  it("toSend_impossibleValue_isLeftToTheFlow", () => {
    expect(callBackToSend(own(), "2026-02-31T10:00", AFTER)).toEqual({ kind: "send", nextAction: "2026-02-31T10:00" });
  });
});

describe("an entry that went out and has no answer (DS-D4b)", () => {
  it("kept_newTime_leadHasAnother_showsKeptAndReplaces", () => {
    const kept = { note: "a", nextActionAt: "2026-12-24T02:00:00.000Z" };
    expect(callBackField(own(T2), undefined, kept, BEFORE)).toEqual({ value: T1_FIELD, ends: null, replaces: T2 });
    // The clock does not change what went out.
    expect(callBackField(own(T2), "", kept, AFTER)).toEqual({ value: T1_FIELD, ends: null, replaces: T2 });
    // The same moment written another way, and a lead without a time: nothing is replaced.
    expect(callBackField(own(T1), undefined, kept, BEFORE).replaces).toBeNull();
    expect(callBackField(own(), undefined, kept, BEFORE).replaces).toBeNull();
  });

  it("kept_endedTime_leadHasAnother_isEmpty_noLine", () => {
    const kept = { note: "a", completedNextActionAt: T1 };
    expect(callBackField(own(T2), undefined, kept, AFTER)).toEqual({ value: "", ends: null, replaces: null });
    // Also when the other time has passed too: the entry ends T1, not this one.
    const late = Date.parse("2026-12-24T09:00:00Z");
    expect(callBackField(own(T2), undefined, kept, late)).toEqual({ value: "", ends: null, replaces: null });
    expect(callBackField(own(T1), undefined, kept, AFTER)).toEqual({ value: "", ends: T1, replaces: null });
  });

  it("kept_plainNote_overdueMeanwhile_staysFilled", () => {
    expect(callBackField(own(T1), undefined, { note: "a" }, AFTER)).toEqual({ value: T1_FIELD, ends: null, replaces: null });
    expect(callBackField(own(), undefined, { note: "a" }, AFTER)).toEqual({ value: "", ends: null, replaces: null });
  });

  it("afterEdit_keptNewTime_isKept", () => {
    const kept = { note: "a", nextActionAt: "2026-12-24T08:00:00.000Z" };
    expect(choiceAfterEdit(kept, own(T1))).toBe(T2_FIELD);
    expect(choiceAfterEdit(kept, own())).toBe(T2_FIELD);
  });

  it("afterEdit_keptEndedTime_onlyWhileTheLeadHasIt", () => {
    const kept = { note: "a", completedNextActionAt: T1 };
    expect(choiceAfterEdit(kept, own(T1))).toBe("");
    expect(choiceAfterEdit(kept, own(T2))).toBeUndefined();
    expect(choiceAfterEdit(kept, own())).toBeUndefined();
  });

  it("afterEdit_keptPlainNote_overdueLead_keepsTheTime_sendsNothing", () => {
    const choice = choiceAfterEdit({ note: "a" }, own(T1));
    expect(choice).toBe(T1_FIELD);
    const read = chosen(choice ?? "", own(T1), AFTER);
    expect(callBackField(own(T1), read, null, AFTER).value).toBe(T1_FIELD);
    expect(send(own(T1), read, AFTER)).toEqual({ kind: "send", nextAction: "" });
    expect(choiceAfterEdit({ note: "a" }, own())).toBeUndefined();
  });
});
