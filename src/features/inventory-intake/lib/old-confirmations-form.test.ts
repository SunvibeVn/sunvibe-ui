import { describe, expect, it } from "vitest";

import type { AccountConfirmations, PaperCheckContext } from "../types";

import {
  EMPTY_OLD_CONFIRMATIONS,
  offeredAnswers,
  offeredSenders,
  OLD_CONFIRMATIONS_VERSION,
  oldConfirmationsAfterRead,
  oldConfirmationsBody,
  oldConfirmationsMissing,
  oldConfirmationsProblems,
  type OldConfirmationsValues,
  withAnswer,
  withCall,
} from "./old-confirmations-form";

const NOW = Date.parse("2026-12-30T03:00:00Z");
const CONFIRMATIONS: AccountConfirmations = {
  questionVersion: OLD_CONFIRMATIONS_VERSION,
  canStop: true,
  endable: true,
  managerChecked: false,
  callAfter: null,
  lastTriedInVain: null,
  answers: [],
  total: 0,
};
const context = (change: AccountConfirmations = {}, rest: Partial<PaperCheckContext> = {}): PaperCheckContext => ({
  proofId: "PR1",
  version: 4,
  landlordVersion: 2,
  leadPhoneUsable: true,
  accountConfirmations: { ...CONFIRMATIONS, ...change },
  ...rest,
});
const YES: OldConfirmationsValues = {
  answer: "AGREED",
  confirmedBy: "LANDLORD",
  method: "CALL",
  contactedAt: "2026-12-30T09:30",
  numbers: ["ORIGINAL_DOCUMENT_PHONE"],
  leadSentBy: "LANDLORD",
  basis: " Pressed it herself in May ",
};
const NO: OldConfirmationsValues = { ...YES, answer: "NOT_AGREED" };
const DOUBT: OldConfirmationsValues = { ...YES, answer: "IN_DOUBT", leadSentBy: "NOT_ASKED" };

describe("what is still needed (paper owner 4.7, Old confirmations)", () => {
  it("oldConfirmationsMissing_eachAnswerAndMethod", () => {
    const rows: [string, OldConfirmationsValues, PaperCheckContext, string[]][] = [
      ["nothing chosen", EMPTY_OLD_CONFIRMATIONS, context(), ["answer"]],
      ["a yes, empty", { ...EMPTY_OLD_CONFIRMATIONS, answer: "AGREED" }, context(), ["confirmedBy", "method", "contactedAt", "leadSentBy", "basis"]],
      ["a no, empty", { ...EMPTY_OLD_CONFIRMATIONS, answer: "NOT_AGREED" }, context(), ["confirmedBy", "method", "contactedAt", "leadSentBy", "basis"]],
      ["a doubt, empty", { ...EMPTY_OLD_CONFIRMATIONS, answer: "IN_DOUBT" }, context(), ["confirmedBy", "leadSentBy", "basis"]],
      ["a yes by phone", YES, context(), []],
      ["a yes on the lead's phone", { ...YES, numbers: ["LEAD_PHONE"] }, context(), []],
      ["a yes on the lead's phone, which staff sent", { ...YES, numbers: ["LEAD_PHONE"], leadSentBy: "STAFF" }, context(), ["independentNumber"]],
      ["a yes on the lead's phone, which does not count", { ...YES, numbers: ["LEAD_PHONE"] }, context({}, { leadPhoneUsable: false }), ["independentNumber"]],
      ["a yes on the record's phone alone", { ...YES, numbers: ["LANDLORD_PHONE"] }, context(), ["independentNumber"]],
      ["a yes at a meeting", { ...YES, method: "IN_PERSON", numbers: [] }, context(), []],
      ["a no on the record's phone", { ...NO, numbers: ["LANDLORD_PHONE"] }, context(), []],
      ["a no on the lead's phone, whoever sent it", { ...NO, numbers: ["LEAD_PHONE"], leadSentBy: "NOT_ASKED" }, context({}, { leadPhoneUsable: false }), []],
      ["a no without a number", { ...NO, numbers: [] }, context(), ["number"]],
      ["a no at a meeting", { ...NO, method: "IN_PERSON", numbers: [] }, context(), []],
      ["a doubt", { ...DOUBT, method: "", contactedAt: "", numbers: [] }, context(), []],
      ["a reason of spaces", { ...DOUBT, basis: "  " }, context(), ["basis"]],
    ];
    for (const [name, values, read, parts] of rows) expect([name, oldConfirmationsMissing(values, read)]).toEqual([name, parts]);
  });

  it("offeredAnswers_followTheServer", () => {
    const answers = [{ answer: "AGREED", holds: true }] as const;
    const rows: [string, PaperCheckContext, string[]][] = [
      ["can stop", context(), ["AGREED", "NOT_AGREED", "IN_DOUBT"]],
      ["no yes with this evidence", context({ endable: false }), ["NOT_AGREED", "IN_DOUBT"]],
      ["a yes holds", context({ canStop: false, endable: false, answers: [...answers] }), ["NOT_AGREED", "IN_DOUBT"]],
      ["a yes holds and somebody tried", context({ canStop: false, answers: [...answers] }), ["AGREED", "NOT_AGREED", "IN_DOUBT"]],
      ["nothing to answer about", context({ canStop: false, endable: false, answers: [{ answer: "NOT_AGREED", holds: false }] }), []],
      ["other questions", context({ questionVersion: "old-confirmations-2027-02" }), []],
      ["not told", { ...context(), accountConfirmations: null }, []],
    ];
    for (const [name, read, offered] of rows) expect([name, offeredAnswers(read)]).toEqual([name, offered]);
  });

  it("offeredSenders_eachAnswer", () => {
    expect(offeredSenders("AGREED")).toEqual(["LANDLORD", "OTHER_NOT_STAFF", "STAFF"]);
    expect(offeredSenders("NOT_AGREED")).toEqual(["LANDLORD", "OTHER_NOT_STAFF", "STAFF", "NOT_ASKED"]);
    expect(offeredSenders("IN_DOUBT")).toEqual(["STAFF", "NOT_ASKED"]);
  });

  it("withAnswer_anotherAnswer_dropsASenderItDoesNotTake", () => {
    expect(withAnswer({ ...NO, leadSentBy: "NOT_ASKED" }, "AGREED")).toEqual({ ...YES, leadSentBy: "" });
    expect(withAnswer(YES, "IN_DOUBT")).toEqual({ ...DOUBT, leadSentBy: "" });
    expect(withAnswer({ ...YES, leadSentBy: "STAFF" }, "IN_DOUBT").leadSentBy).toBe("STAFF");
    expect(withAnswer(YES, "NOT_AGREED")).toEqual(NO);
  });
});

describe("the call (paper owner 4.7)", () => {
  it("withCall_anotherMethod_whereACallIsNotEnough_asksForItsTimeAgain", () => {
    const checked = context({ managerChecked: true });
    // The time of the call that did not serve must not become that of a meeting.
    expect(withCall(YES, { method: "IN_PERSON" }, checked)).toEqual({ ...YES, method: "IN_PERSON", contactedAt: "", numbers: [] });
    expect(withCall(NO, { method: "IN_PERSON" }, checked).contactedAt).toBe("");
    expect(withCall(YES, { method: "CALL" }, checked)).toEqual(YES);
    expect(withCall({ ...YES, method: "" }, { method: "IN_PERSON" }, checked).contactedAt).toBe(YES.contactedAt);
    expect(withCall(YES, { contactedAt: "2026-12-30T09:40" }, checked)).toEqual({ ...YES, contactedAt: "2026-12-30T09:40" });
    expect(withCall(YES, { method: "IN_PERSON" }, context())).toEqual({ ...YES, method: "IN_PERSON" });
  });
});

describe("what is wrong with the values (paper owner 4.7, Its time)", () => {
  const timeOf = (values: OldConfirmationsValues, contactedAt: string, change: AccountConfirmations = {}) =>
    oldConfirmationsProblems({ ...values, contactedAt }, context(change), NOW).contactedAt;

  it("oldConfirmationsProblems_time_eachEdge", () => {
    for (const values of [YES, NO]) {
      expect(timeOf(values, "")).toBe("invalid");
      expect(timeOf(values, "2026-12-30T10:00")).toBeUndefined();
      expect(timeOf(values, "2026-12-30T10:01")).toBe("future");
      expect(timeOf(values, "2026-12-29T10:00")).toBeUndefined();
      expect(timeOf(values, "2026-12-29T09:59")).toBe("tooOld");
    }
    // The field has minutes: a call in the minute of `callAfter` counts as before it.
    const callAfter = "2026-12-30T02:10:20Z";
    expect(timeOf(YES, "2026-12-30T09:10", { callAfter })).toBe("notAfter");
    expect(timeOf(YES, "2026-12-30T09:11", { callAfter })).toBeUndefined();
    // Of both limits the later one is named, so that nobody corrects a time twice.
    expect(timeOf(YES, "2026-12-28T09:00", { callAfter })).toBe("notAfter");
    expect(timeOf(YES, "2026-12-28T09:00", { callAfter: "2026-12-28T05:00:00Z" })).toBe("tooOld");
  });

  it("oldConfirmationsProblems_no_asksLess", () => {
    const change = { callAfter: "2026-12-30T02:30:00Z", managerChecked: true };
    expect(oldConfirmationsProblems({ ...NO, contactedAt: "2026-12-30T09:00" }, context(change), NOW)).toEqual({});
    // A doubt has no call, so nothing of one is wrong.
    expect(oldConfirmationsProblems({ ...DOUBT, contactedAt: "2030-01-01T00:00" }, context(change), NOW)).toEqual({});
  });

  it("oldConfirmationsProblems_managerChecked_needsAMeeting", () => {
    for (const confirmedBy of ["LANDLORD", "SOMEBODY_ELSE", "NOT_KNOWN"] as const) {
      const read = context({ managerChecked: true });
      expect(oldConfirmationsProblems({ ...YES, confirmedBy }, read, NOW)).toEqual({ method: "meeting" });
      expect(oldConfirmationsProblems({ ...YES, confirmedBy, method: "IN_PERSON" }, read, NOW)).toEqual({});
      // What the server did not state counts as the narrower fact.
      expect(oldConfirmationsProblems({ ...YES, confirmedBy }, context({ managerChecked: undefined }), NOW)).toEqual({ method: "meeting" });
      // Nobody has to look for a number first to read that a call does not serve.
      expect(oldConfirmationsMissing({ ...YES, confirmedBy, numbers: [] }, read)).toEqual([]);
    }
  });

  it("oldConfirmationsProblems_reason_isCheckedForEachAnswer", () => {
    for (const values of [YES, NO, DOUBT]) {
      expect(oldConfirmationsProblems({ ...values, basis: "x".repeat(2001) }, context(), NOW)).toEqual({ basis: "tooLong" });
    }
  });
});

describe("the body (paper owner 7.1)", () => {
  it("oldConfirmationsBody_onlyItsFields", () => {
    const common = { proofId: "PR1", confirmedBy: "LANDLORD", questionVersion: OLD_CONFIRMATIONS_VERSION, basis: "Pressed it herself in May" };
    const call = { method: "CALL", contactedAt: "2026-12-30T02:30:00.000Z" };
    expect(oldConfirmationsBody({ ...YES, numbers: ["ORIGINAL_DOCUMENT_PHONE", "LEAD_PHONE"] }, context())).toEqual({
      ...common, ...call, answer: "AGREED", leadSentBy: "LANDLORD", numbersUsed: ["LEAD_PHONE", "ORIGINAL_DOCUMENT_PHONE"],
    });
    // A phone that does not count is not claimed for a yes; a no rests on none.
    const staff = { numbers: ["LEAD_PHONE", "ORIGINAL_DOCUMENT_PHONE"], leadSentBy: "STAFF" } as const;
    expect(oldConfirmationsBody({ ...YES, ...staff }, context()).numbersUsed).toEqual(["ORIGINAL_DOCUMENT_PHONE"]);
    expect(oldConfirmationsBody({ ...NO, ...staff }, context()).numbersUsed).toEqual(["LEAD_PHONE", "ORIGINAL_DOCUMENT_PHONE"]);
    // Whole bodies: no numbers for a meeting, nothing of a call for a doubt, and no version of the intake or the record.
    expect(oldConfirmationsBody({ ...NO, method: "IN_PERSON" }, context())).toEqual({ ...common, ...call, method: "IN_PERSON", answer: "NOT_AGREED", leadSentBy: "LANDLORD" });
    for (const leadSentBy of ["STAFF", "NOT_ASKED"] as const) {
      expect(oldConfirmationsBody({ ...DOUBT, leadSentBy }, context())).toEqual({ ...common, answer: "IN_DOUBT", leadSentBy });
    }
  });
});

describe("what was typed, beside a new read (P7-D10)", () => {
  const before = { proofId: "PR1", landlordVersion: 2 };

  it("oldConfirmationsAfterRead_sameEvidence_keepsEverything", () => {
    expect(oldConfirmationsAfterRead(YES, before, context({ callAfter: "2026-12-30T02:50:00Z" }))).toEqual(YES);
    expect(oldConfirmationsAfterRead(YES, null, context())).toEqual(YES);
  });

  it("oldConfirmationsAfterRead_otherEvidence_dropsEverything", () => {
    expect(oldConfirmationsAfterRead(YES, before, context({}, { proofId: "PR2" }))).toEqual(EMPTY_OLD_CONFIRMATIONS);
  });

  it("oldConfirmationsAfterRead_changedRecord_dropsTheNumbers", () => {
    expect(oldConfirmationsAfterRead(YES, before, context({}, { landlordVersion: 3 }))).toEqual({ ...YES, numbers: [] });
  });

  it("oldConfirmationsAfterRead_answerNotOfferedAnyMore_keepsTheText", () => {
    expect(oldConfirmationsAfterRead(YES, before, context({ endable: false }))).toEqual({ ...YES, answer: "" });
    expect(oldConfirmationsAfterRead(NO, before, context({ endable: false }))).toEqual(NO);
  });

  it("oldConfirmationsAfterRead_nothingToldAnyMore_dropsEverything", () => {
    for (const accountConfirmations of [null, undefined]) {
      expect(oldConfirmationsAfterRead(YES, before, { ...context(), accountConfirmations })).toEqual(EMPTY_OLD_CONFIRMATIONS);
    }
  });
});
