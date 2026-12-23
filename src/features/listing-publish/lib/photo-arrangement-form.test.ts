import { describe, expect, it } from "vitest";

import { type ArrangementValues, movePhoto } from "./photo-arrangement-form";

const VALUES: ArrangementValues = { photoIds: ["A", "B", "C"], coverPhotoId: "B" };

describe("movePhoto (listing-publish E06-S13, US-3 AC-4, S13-AC-1)", () => {
  it("movePhoto_edges_unchanged: the first photo does not go up, the last not down, and a photo that is not in the list moves nothing", () => {
    expect(movePhoto(VALUES, "A", "up")).toEqual(VALUES);
    expect(movePhoto(VALUES, "C", "down")).toEqual(VALUES);
    expect([movePhoto(VALUES, "Z", "up"), movePhoto(VALUES, "Z", "down")]).toEqual([VALUES, VALUES]);
  });

  it("movePhoto_middle_swapsWithNeighbour: a photo changes places with its neighbour only; the cover stays the photo it was, and the values given are not changed", () => {
    expect(movePhoto(VALUES, "B", "up")).toEqual({ photoIds: ["B", "A", "C"], coverPhotoId: "B" });
    expect(movePhoto(VALUES, "B", "down")).toEqual({ photoIds: ["A", "C", "B"], coverPhotoId: "B" });
    expect(movePhoto(VALUES, "A", "down")).toEqual({ photoIds: ["B", "A", "C"], coverPhotoId: "B" });
    expect(movePhoto(VALUES, "C", "up")).toEqual({ photoIds: ["A", "C", "B"], coverPhotoId: "B" });
    expect(VALUES).toEqual({ photoIds: ["A", "B", "C"], coverPhotoId: "B" });
  });
});
