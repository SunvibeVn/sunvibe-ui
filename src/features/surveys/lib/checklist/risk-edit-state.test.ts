import { describe, expect, it } from "vitest";

import { B, C, P1, P2 } from "./fixtures.test-support";
import { editsOver, touchedRisks } from "./risk-edit-state";
import { unitKey } from "./units";

const RISK = unitKey.hazard("H1");
const OPEN = {
  hazardId: "H1",
  spaceId: P1,
  previous: null,
  description: "Loose railing",
  severity: "MINOR",
  status: "OPEN",
  statusNote: null,
  ownerReportedOn: null,
  receivedByUserId: null,
  relayBasis: null,
};
const REPORT = { status: "OWNER_REPORTED_FIXED", statusNote: "Fixed", ownerReportedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Told in the office" };
const stored = (risk: Record<string, unknown>) => new Map<string, unknown>([[RISK, { ...OPEN, ...risk }]]);
const over = (typed: Record<string, unknown>, touched: string[] | undefined, now: Record<string, unknown>) =>
  editsOver({ [RISK]: { ...OPEN, ...typed } }, touched === undefined ? undefined : ({ [RISK]: touched } as never), stored(now))[RISK];

describe("the parts of a stored risk that the user has touched (SV-465)", () => {
  it.each([
    ["description", { description: "Loose rail on the stairs" }],
    ["severity", { severity: "IMPORTANT" }],
    ["space", { spaceId: P2 }],
    ["link", { previous: { checklistId: "C1", hazardId: "H0" } }],
    ["report", { status: "OBSERVED_RESOLVED" }],
    ["report", { statusNote: "Fixed again" }],
    ["report", { ownerReportedOn: "2026-10-21" }],
    ["report", { receivedByUserId: C }],
    ["report", { relayBasis: "Her message" }],
  ])("touched_%s_alone: %o", (part, change) => {
    expect(touchedRisks({ [RISK]: { ...OPEN, ...REPORT, ...change } }, stored(REPORT))).toEqual({ [RISK]: [part] });
  });

  it("touched_differsFromWhatWasSent_alsoWhenItEqualsTheStored", () => {
    const sent = { [RISK]: { ...OPEN, description: "Loose rail on the stairs" } };
    expect(touchedRisks({ [RISK]: { ...OPEN, severity: "IMPORTANT" } }, stored({}), sent)).toEqual({ [RISK]: ["description", "severity"] });
    // The removal of the whole risk was sent, and it is put back: all of it is the user's.
    expect(touchedRisks({ [RISK]: OPEN }, stored({}), { [RISK]: null })[RISK]).toHaveLength(5);
  });

  it("touched_aNewRisk_aRemovedOne_andOtherUnits_haveNoParts", () => {
    expect(touchedRisks({ [RISK]: OPEN, "safety/egress": "x" }, new Map())).toEqual({});
    expect(touchedRisks({ [RISK]: null }, stored({}))).toEqual({});
  });

  it("over_untouchedPartsFollowTheStored_touchedOnesStay", () => {
    expect(over({ description: "Mine" }, ["description"], { ...REPORT, severity: "IMPORTANT", spaceId: P2 })).toEqual({
      ...OPEN,
      ...REPORT,
      description: "Mine",
      severity: "IMPORTANT",
      spaceId: P2,
    });
  });

  it("over_theReportGoesAsOne_neverMixed", () => {
    const mine = { ...REPORT, ownerReportedOn: "2026-10-21", receivedByUserId: C, relayBasis: "Her message" };
    expect(over(mine, ["report"], { ...REPORT, statusNote: "Fixed with screws" })).toEqual({ ...OPEN, ...mine });
    expect(over(mine, ["severity"], { ...REPORT, statusNote: "Fixed with screws" })).toEqual({ ...OPEN, ...REPORT, statusNote: "Fixed with screws" });
  });

  it("over_partsNotKnown_theWholeEditStays", () => {
    expect(over({ description: "Mine" }, undefined, REPORT)).toEqual({ ...OPEN, description: "Mine" });
  });

  it("over_aRemovalAndARiskThatIsGone_stay", () => {
    expect(editsOver({ [RISK]: null }, {}, stored(REPORT))).toEqual({ [RISK]: null });
    expect(editsOver({ [RISK]: OPEN }, { [RISK]: ["description"] }, new Map())).toEqual({ [RISK]: OPEN });
  });
});
