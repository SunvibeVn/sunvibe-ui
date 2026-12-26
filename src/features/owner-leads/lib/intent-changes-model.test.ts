import { describe, expect, it } from "vitest";

import { newestIntentChanges } from "./intent-changes-model";

describe("newestIntentChanges", () => {
  it("newestIntentChanges_aListWithItsTotal_givesTheTotalAndTheOldestCycle", () => {
    expect(newestIntentChanges({ intentChanges: [{ newIntentCycle: 26 }, { newIntentCycle: 27 }], intentChangesTotal: 45 })).toEqual({
      total: 45,
      lowestCycle: 26,
    });
  });

  it.each([
    ["noTotal", { intentChanges: [{ newIntentCycle: 2 }] }],
    ["noChanges", { intentChanges: [], intentChangesTotal: 0 }],
    ["noList", { intentChangesTotal: 3 }],
    ["noCycle", { intentChanges: [{ reason: "r" }], intentChangesTotal: 3 }],
  ])("newestIntentChanges_%s_isNull", (_name, lead) => {
    expect(newestIntentChanges(lead)).toBeNull();
  });
});
