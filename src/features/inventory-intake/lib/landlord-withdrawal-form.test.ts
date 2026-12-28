import { describe, expect, it } from "vitest";

import { everythingGone, newWithdrawal, withdrawalBody, withdrawalProblems, type WithdrawalValues } from "./landlord-withdrawal-form";
import type { WithdrawalOffer } from "./landlord-withdrawal-model";

const TODAY = "2026-12-28";
const VALUES: WithdrawalValues = { everything: false, toldOn: "2026-12-27", channel: "PHONE_CALL", informant: "LANDLORD" };
const OFFER: WithdrawalOffer = {
  property: true,
  everything: { homes: 3, proofId: "PR1", landlordVersion: 7 },
  version: 5,
  recorded: null,
};

describe("what staff write about a withdrawal (paper owner 4.7, 7.1, BR-30)", () => {
  it("withdrawalProblems_day_todayInVietnamIsTheLatest", () => {
    const rows: [string, unknown][] = [
      [TODAY, undefined],
      ["2026-12-01", undefined],
      ["1900-01-01", undefined],
      ["", "required"],
      ["2026-12-29", "tooLate"],
      // A date field takes years of up to six digits, which no longer compare as text.
      ["12026-12-01", "tooLate"],
      ["1899-12-31", "invalid"],
    ];
    for (const [toldOn, wanted] of rows) {
      expect([toldOn, withdrawalProblems({ ...VALUES, toldOn }, TODAY).toldOn]).toEqual([toldOn, wanted]);
    }
  });

  it("withdrawalProblems_nothingChosen_namesEachPart", () => {
    expect(newWithdrawal(TODAY)).toEqual({ toldOn: TODAY, channel: "", informant: "" });
    expect(withdrawalProblems(newWithdrawal(TODAY), TODAY)).toEqual({ channel: "required", informant: "required" });
    expect(withdrawalProblems(VALUES, TODAY)).toEqual({});
  });

  it("withdrawalBody_property_carriesNoRecord", () => {
    const body = { scope: "PROPERTY", toldOn: "2026-12-27", channel: "PHONE_CALL", informant: "LANDLORD", expectedVersion: 5 };
    // The server refuses the record's fields on this scope, so they are not there at all.
    expect(Object.entries(withdrawalBody(VALUES, OFFER)).sort()).toEqual(Object.entries(body).sort());
  });

  it("everythingGone_chosenBeforeANewerRead_isNotAnotherChoice", () => {
    const gone = { ...OFFER, everything: null };
    const rows: [boolean | undefined, WithdrawalOffer, boolean][] = [
      [true, gone, true],
      [true, OFFER, false],
      [false, gone, false],
      [undefined, gone, false],
    ];
    for (const [everything, offer, wanted] of rows) expect([everything, everythingGone({ ...VALUES, everything }, offer)]).toEqual([everything, wanted]);
  });

  it("withdrawalBody_everything_carriesWhatWasShown", () => {
    expect(withdrawalBody({ ...VALUES, everything: true, channel: "EMAIL", informant: "OTHER_PERSON" }, OFFER)).toEqual({
      scope: "LANDLORD",
      toldOn: "2026-12-27",
      channel: "EMAIL",
      informant: "OTHER_PERSON",
      expectedVersion: 5,
      proofId: "PR1",
      landlordVersion: 7,
      affectedProperties: 3,
    });
  });

  it("withdrawalBody_noCurrentIntake_sendsNoVersion", () => {
    expect(withdrawalBody(VALUES, { ...OFFER, version: null }).expectedVersion).toBeNull();
  });
});
