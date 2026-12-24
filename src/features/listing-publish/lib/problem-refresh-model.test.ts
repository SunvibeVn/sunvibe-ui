import { describe, expect, it } from "vitest";

import type { ListingRevisionDetail } from "../types";

import { asksForReady, withNewProblems } from "./problem-refresh-model";

const NOT_READY = { part: "PHOTO_FILE", rule: "NOT_READY", position: null } as const;
const COVER = { part: "PHOTO_COVER", rule: "REQUIRED", position: null } as const;
const DESCRIPTION = { part: "DESCRIPTION", rule: "REQUIRED", position: null } as const;

const SHOWN: ListingRevisionDetail = {
  listingId: "01JG000000000000000000000L",
  revisionNo: 1,
  status: "DRAFT",
  createdAt: "2026-12-20T03:15:00Z",
  updatedAt: "2026-12-21T03:15:00Z",
  title: "Phòng trọ",
  description: null,
  features: {
    furnishing: null,
    airConditioner: true,
    waterHeater: false,
    fridge: false,
    washingMachine: null,
    kitchen: null,
    balcony: false,
    elevator: false,
    motorbikeParking: false,
    carParking: false,
    internet: false,
    pets: null,
    noSharedLandlord: false,
    flexibleHours: false,
  },
  termsSnapshot: null,
  unitSnapshot: null,
  submittedAt: null,
  dataVersion: 4,
  problems: [DESCRIPTION, COVER, NOT_READY],
};

describe("the quiet read of a Draft's problems (listing-publish E06-S13, spec section 6, E06S13-P15, S13-AC-20)", () => {
  it("asksForReady_eachEntry_onlyTheFile: only the entry that every photo must be ready can go away when a check ends", () => {
    expect([[], [DESCRIPTION, COVER], [NOT_READY], [DESCRIPTION, COVER, NOT_READY]].map(asksForReady)).toEqual([false, false, true, true]);
    // Another rule of that part, and that rule of another part, are not it.
    const others = [
      { part: "PHOTO_FILE", rule: "REQUIRED", position: null },
      { part: "PHOTO_COVER", rule: "NOT_READY", position: null },
    ] as ListingRevisionDetail["problems"];
    expect(asksForReady(others)).toBe(false);
  });

  it("withNewProblems_anyDifference_null: an answer of another revision, status, data version or stored value is not taken", () => {
    const others: Partial<ListingRevisionDetail>[] = [
      { revisionNo: 2 },
      { status: "PENDING_REVIEW" },
      { dataVersion: 5 },
      { title: "Phòng trọ gần chợ" },
      { description: "Phòng rộng." },
      { features: { ...SHOWN.features, fridge: true } },
    ];
    expect(others.map((patch) => withNewProblems(SHOWN, { ...SHOWN, problems: [COVER], ...patch }))).toEqual(others.map(() => null));
  });

  it("withNewProblems_sameRevision_onlyProblemsReplaced: the same stored revision takes the answer's problems and nothing else", () => {
    const next = withNewProblems(SHOWN, { ...SHOWN, updatedAt: "2026-12-23T03:15:00Z", problems: [DESCRIPTION, COVER] });
    expect(next).toEqual({ ...SHOWN, problems: [DESCRIPTION, COVER] });
    expect(SHOWN.problems).toHaveLength(3);
  });
});
