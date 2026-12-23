// Pinned before listing-publish E06-S9 (spec section 8.2); only its section 8.3 edits change it.
import { describe, expect, it } from "vitest";

import { EMPTY_DECISION_FORM, type DecisionFormValues } from "../lib/review-decision-form";

import { reviewDecisionSchema } from "./review-decision.schema";

const RETURN: DecisionFormValues = { ...EMPTY_DECISION_FORM, outcome: "NEEDS_CHANGES", changeReasons: ["MISSING_INFORMATION"], note: "Thiếu diện tích." };

/** The fields the schema refuses, by the first segment of each issue's path, with each issue's problem code. */
function problems(values: DecisionFormValues): Record<string, string> {
  const result = reviewDecisionSchema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
}

describe("review decision schema (listing-publish E06-S4, E06S4-D6, E06S4-P10)", () => {
  it("reviewDecisionSchema_note_edgeAndCounterBounds: 1,000 code points after the counter's normalization pass and 1,001 fail; over 4,000 UTF-16 units fails before; CR LF counts as one", () => {
    const emoji = "😀";
    expect(problems({ ...RETURN, note: emoji.repeat(1000) })).toEqual({});
    expect(problems({ ...RETURN, note: emoji.repeat(1001) })).toEqual({ note: "noteTooLong" });
    // 4,001 UTF-16 units of which only 1,000 code points stay after trimming: the edge bound refuses it.
    expect(problems({ ...RETURN, note: `${" ".repeat(3001)}${"a".repeat(1000)}` })).toEqual({ note: "noteTooLong" });
    expect(problems({ ...RETURN, note: `${" ".repeat(3000)}${"a".repeat(1000)}` })).toEqual({});
    // CR LF is one line feed, the ends are trimmed, and a letter with a combining accent is one character.
    expect(problems({ ...RETURN, note: `${"a".repeat(998)}\r\nb` })).toEqual({});
    expect(problems({ ...RETURN, note: `${"é".repeat(1000)}  \n` })).toEqual({});
    expect(problems({ ...RETURN, note: `${"a".repeat(999)}\r\nb` })).toEqual({ note: "noteTooLong" });
  });

  it("reviewDecisionSchema_codes_closedListsAndMaxSeven: the outcome, the reasons and the group are the contract's closed lists, the reasons at most seven; the shape that only the server checks passes", () => {
    expect(problems({ ...RETURN, outcome: null })).toEqual({ outcome: "outcome" });
    expect(problems({ ...RETURN, outcome: "PUBLISHED" as never })).toEqual({ outcome: "outcome" });
    expect(problems({ ...RETURN, changeReasons: ["PHOTO_TOO_DARK"] })).toEqual({ changeReasons: "changeReasons" });
    const seven = ["CONTENT_MISMATCH", "PHOTO_NOT_ACCEPTED", "PHOTO_OUTSIDE_CONSENT", "TEXT_RULE_VIOLATION", "MISSING_INFORMATION", "TERMS_MISMATCH", "OTHER"];
    expect(problems({ ...RETURN, changeReasons: seven })).toEqual({});
    expect(problems({ ...RETURN, changeReasons: [...seven, "OTHER"] })).toEqual({ changeReasons: "changeReasons" });
    expect(problems({ ...RETURN, outcome: "REJECTED", rejectionGroup: "SPAM" })).toEqual({ rejectionGroup: "rejectionGroup" });

    // What only the server checks (decisionMatchesOutcome, E06S4-P10) and the control characters pass here.
    expect(problems({ ...RETURN, changeReasons: [], note: "" })).toEqual({});
    expect(problems({ ...RETURN, outcome: "APPROVED", checks: [], note: "a note" })).toEqual({});
    expect(problems({ ...RETURN, outcome: "REJECTED", rejectionGroup: null })).toEqual({});
    expect(problems({ ...RETURN, note: "bell \u0007" })).toEqual({});
    expect(problems({ ...RETURN, outcome: "REJECTED", rejectionGroup: "WRONG_UNIT" })).toEqual({});
  });

  it("reviewDecisionSchema_checks_everyCodeOfTheChecklist: the checks are whatever codes the review read listed: five today, seven with checklist version 2, one this UI has never heard of; all are kept, and only the list's size and its element type are refused (SV-413, SV-240)", () => {
    const five = ["CONTENT_MATCHES_UNIT", "TEXT_FOLLOWS_RULES", "TERMS_MATCH_AGREEMENT", "NO_FRAUD_SIGNS", "AGREEMENT_END_AND_RIGHT"];
    const seven = [...five, "PHOTOS_FOLLOW_RULES", "EARLIER_LISTINGS_CHECKED"];
    for (const checks of [five, seven, [...seven, "A_LATER_CHECK"]]) {
      expect(reviewDecisionSchema.safeParse({ ...RETURN, outcome: "APPROVED", checks }).data?.checks).toEqual(checks);
    }
    expect(problems({ ...RETURN, checks: Array.from({ length: 20 }, () => "A_CHECK") })).toEqual({});
    expect(problems({ ...RETURN, checks: Array.from({ length: 21 }, () => "A_CHECK") })).toEqual({ checks: "checks" });
    expect(problems({ ...RETURN, checks: [1] as never })).toEqual({ checks: "checks" });
  });

  it("reviewDecisionSchema_handlingNote_optionalWithTheNotesBounds: the handling reason is optional and bounded as the note: 1,000 code points pass, 1,001 and over 4,000 UTF-16 units fail (listing-publish E06-S9, E06S9-P5)", () => {
    const approve: DecisionFormValues = { ...RETURN, outcome: "APPROVED", changeReasons: [], note: "" };
    expect(problems(approve)).toEqual({});
    expect(problems({ ...approve, handlingNote: "" })).toEqual({});
    const emoji = "😀";
    expect(problems({ ...approve, handlingNote: emoji.repeat(1000) })).toEqual({});
    expect(problems({ ...approve, handlingNote: emoji.repeat(1001) })).toEqual({ handlingNote: "noteTooLong" });
    expect(problems({ ...approve, handlingNote: `${" ".repeat(3001)}${"a".repeat(1000)}` })).toEqual({ handlingNote: "noteTooLong" });
    expect(problems({ ...approve, handlingNote: `${"a".repeat(998)}\r\nb` })).toEqual({});
  });

  it("reviewDecisionSchema_photoIds_optionalUpToTwenty: the photos a return names are optional and at most 20, and stay in what the schema returns; whether the reason needs one is the form's (listing-publish E06-S13, E06S13-P21, P23)", () => {
    const named = (notAcceptedPhotoIds: string[]) => ({ ...RETURN, changeReasons: ["PHOTO_NOT_ACCEPTED"], notAcceptedPhotoIds });
    const ids = Array.from({ length: 21 }, (_, index) => `P${index}`);
    expect(problems({ ...RETURN, changeReasons: ["PHOTO_NOT_ACCEPTED"] })).toEqual({});
    expect(problems(named([]))).toEqual({});
    expect(reviewDecisionSchema.safeParse(named(ids.slice(1))).data?.notAcceptedPhotoIds).toEqual(ids.slice(1));
    expect(problems(named(ids))).toEqual({ notAcceptedPhotoIds: "notAcceptedPhotoIds" });
    expect(problems(named([1] as never))).toEqual({ notAcceptedPhotoIds: "notAcceptedPhotoIds" });
  });
});
