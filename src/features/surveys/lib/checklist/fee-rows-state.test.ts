import { describe, expect, it } from "vitest";

import { addFeeRow, checkedPlace, removeFeeRow, startFeeRows, syncFeeRows } from "./fee-rows-state";

const CHECK = {};

describe("fee rows (survey-checklist SV-324)", () => {
  it("feeRows_removeAndAdd_everyOtherRowKeepsItsId", () => {
    const rows = addFeeRow(removeFeeRow(startFeeRows(3, CHECK), 1));
    expect(rows.ids).toEqual([0, 2, 3]);
    expect(rows.ids.map((_, at) => checkedPlace(rows, at))).toEqual([0, 2, null]);
    expect(syncFeeRows(rows, 3, CHECK)).toBe(rows);
  });

  it("feeRows_anotherCheck_countsPlacesFromTheListItSaw", () => {
    const rows = syncFeeRows(removeFeeRow(startFeeRows(2, CHECK), 0), 1, {});
    expect(rows.ids).toEqual([1]);
    expect(checkedPlace(rows, 0)).toBe(0);
  });

  it("feeRows_listFromOutside_isNewAndUnchecked", () => {
    const rows = syncFeeRows(removeFeeRow(startFeeRows(2, CHECK), 0), 2, CHECK);
    expect(rows.ids).toEqual([2, 3]);
    expect(checkedPlace(rows, 0)).toBeNull();
    expect(syncFeeRows(rows, 2, CHECK)).toBe(rows);
    expect(checkedPlace(syncFeeRows(rows, 1, {}), 0)).toBe(0);
  });
});
