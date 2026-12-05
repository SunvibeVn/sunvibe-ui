import { beforeEach, describe, expect, it, vi } from "vitest";

// The stored lookup's tags and lifetime (listing-detail E07-S1 spec E07S1-D9). Outside Next the "use cache" directive
// is a plain string, so the test sees the calls the directive's scope makes.
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("../services/public-listing-api", () => ({ readPublicListing: vi.fn() }));

import { cacheLife, cacheTag } from "next/cache";

import { readPublicListing } from "../services/public-listing-api";

import { lookupListing } from "./listing-lookup.server";
import { PUBLIC_LISTING } from "./public-listing.test-support";

describe("lookupListing", () => {
  beforeEach(() => {
    vi.mocked(cacheLife).mockReset();
    vi.mocked(cacheTag).mockReset();
    vi.mocked(readPublicListing).mockReset();
  });

  it("listingLookup_tagsAndLife_thenTheRead", async () => {
    vi.mocked(readPublicListing).mockResolvedValue({ kind: "found", listing: PUBLIC_LISTING });

    await expect(lookupListing("TD-2222-2222")).resolves.toEqual({ kind: "found", listing: PUBLIC_LISTING });

    expect(vi.mocked(cacheTag).mock.calls).toEqual([["listing-TD-2222-2222", "listings"]]);
    expect(vi.mocked(cacheLife).mock.calls).toEqual([[{ revalidate: 900, expire: 3600 }]]);
    expect(vi.mocked(readPublicListing).mock.calls).toEqual([["TD-2222-2222"]]);
  });

  it("listingLookup_failedRead_rejectsAsItIs", async () => {
    const failure = new Error("listing read failed");
    vi.mocked(readPublicListing).mockRejectedValue(failure);

    await expect(lookupListing("TD-4444-4444")).rejects.toBe(failure);
  });
});
