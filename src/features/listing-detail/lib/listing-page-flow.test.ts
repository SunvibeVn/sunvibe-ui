import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import type { ListingLookupResult, PublicListing } from "../types";

import { decideListingPage } from "./listing-page-flow";
import { PUBLIC_LISTING } from "./public-listing.test-support";

// The decision of a listing page, in the order of listing-detail E07-S1 spec E07S1-D11 (U-1): switch, segment, lookup,
// not found whatever the words, redirect to the canonical address, show.
const LISTING: PublicListing = {
  ...PUBLIC_LISTING,
  code: "TD-7K3M-Q9TX",
  urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau",
};
const CANONICAL = "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-7k3m-q9tx";

function recordingLookup(answer: ListingLookupResult | Error) {
  const calls: string[] = [];
  const lookup = async (code: string): Promise<ListingLookupResult> => {
    calls.push(code);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, lookup };
}

/** Every file whose decision may read only the switch, the segment and the lookup (DP-1 in part; E07S1-P9 item 1). */
const SOURCES_READING_NO_REQUEST_DATA = [
  "src/features/listing-detail/lib/listing-page-flow.ts",
  "src/app/(public-listing)/properties/[slug]/page.tsx",
];
const REQUEST_READS = ["next/headers", "cookies(", "headers(", "draftMode(", "connection(", "searchParams"];

describe("decideListingPage", () => {
  it("decideListingPage_switchOff_notFoundNoLookup", async () => {
    const { calls, lookup } = recordingLookup({ kind: "found", listing: LISTING });

    await expect(decideListingPage({ enabled: false, segment: CANONICAL, lookup })).resolves.toEqual({
      kind: "not-found",
    });
    expect(calls).toEqual([]);
  });

  it("decideListingPage_malformedSegment_notFoundNoLookup", async () => {
    const { calls, lookup } = recordingLookup({ kind: "found", listing: LISTING });

    for (const segment of ["placeholder", "xtd-7k3m-q9tx"]) {
      await expect(decideListingPage({ enabled: true, segment, lookup }), segment).resolves.toEqual({
        kind: "not-found",
      });
    }
    expect(calls).toEqual([]);
  });

  it("decideListingPage_notFound_noRedirectWhateverTheWords", async () => {
    const { calls, lookup } = recordingLookup({ kind: "not-found" });
    const segments = [CANONICAL, "nha-td-7k3m-q9tx", "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-TD-7K3M-Q9TX"];

    for (const segment of segments) {
      await expect(decideListingPage({ enabled: true, segment, lookup }), segment).resolves.toEqual({
        kind: "not-found",
      });
    }
    expect(calls).toEqual(["TD-7K3M-Q9TX", "TD-7K3M-Q9TX", "TD-7K3M-Q9TX"]);
  });

  it("decideListingPage_otherWordsNoWordsUpperCase_redirectToCanonical", async () => {
    const { lookup } = recordingLookup({ kind: "found", listing: LISTING });

    for (const segment of [
      "nha-td-7k3m-q9tx",
      "td-7k3m-q9tx",
      "căn-hộ-td-7k3m-q9tx",
      "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-TD-7K3M-Q9TX",
    ]) {
      await expect(decideListingPage({ enabled: true, segment, lookup }), segment).resolves.toEqual({
        kind: "redirect",
        path: "/properties/can-ho-chung-cu-2-phong-ngu-phuong-hai-chau-td-7k3m-q9tx",
      });
    }
  });

  it("decideListingPage_canonical_show", async () => {
    const { calls, lookup } = recordingLookup({ kind: "found", listing: LISTING });

    await expect(decideListingPage({ enabled: true, segment: CANONICAL, lookup })).resolves.toEqual({
      kind: "show",
      listing: LISTING,
    });
    expect(calls).toEqual(["TD-7K3M-Q9TX"]);
  });

  it("decideListingPage_lookupThrows_rejectsWithTheSameError", async () => {
    const failure = new Error("listing read failed");
    const { lookup } = recordingLookup(failure);

    const thrown = await decideListingPage({ enabled: true, segment: CANONICAL, lookup }).then(
      () => null,
      (error: unknown) => error,
    );

    expect(thrown).toBe(failure);
  });

  it("decideListingPage_readsNoRequestData", () => {
    for (const file of SOURCES_READING_NO_REQUEST_DATA) {
      const source = readFileSync(path.resolve(file), "utf8");
      for (const read of REQUEST_READS) {
        expect(source.includes(read), `${file} holds ${read}`).toBe(false);
      }
    }
  });
});
