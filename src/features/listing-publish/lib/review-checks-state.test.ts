import { describe, expect, it } from "vitest";

import { type CheckedState, checkedStateChanged, lastSeen } from "./review-checks-state";

const BEFORE: CheckedState = { review: "r1", marks: "m1", photos: "p1" };

describe("checkedStateChanged (SV-485)", () => {
  it("the same state is no change, and one that differs is", () => {
    expect(checkedStateChanged(BEFORE, { ...BEFORE })).toBe(false);
    for (const part of ["review", "marks", "photos"] as const) expect(checkedStateChanged(BEFORE, { ...BEFORE, [part]: "other" })).toBe(true);
  });

  it("what is still being read says nothing yet; what came where nothing was is a change", () => {
    expect(checkedStateChanged(BEFORE, { ...BEFORE, marks: null, photos: null })).toBe(false);
    expect(checkedStateChanged({ ...BEFORE, marks: null }, BEFORE)).toBe(true);
  });

  it("a list the page does not show at the moment is compared as it was last seen", () => {
    expect(lastSeen(BEFORE, { review: "r2", marks: null, photos: "p2" })).toEqual({ review: "r2", marks: "m1", photos: "p2" });
    expect(lastSeen(null, { ...BEFORE, marks: null })).toEqual({ ...BEFORE, marks: null });
  });
});
