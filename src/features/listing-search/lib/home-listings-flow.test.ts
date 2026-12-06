import { describe, expect, it, vi } from "vitest";

import type { PublicListingsResult } from "../types";

import { decideHomeListings } from "./home-listings-flow";
import { cards, listOf } from "./public-listing-card.test-support";

// The home list's states (listing-search E07-S13 spec E07S13-D4, D7; AC-1, AC-3, AC-5, AC-6, AC-8): off, shown, empty,
// past-end and failed, decided from one read of the given page.
const ok = (list: ReturnType<typeof listOf>): PublicListingsResult => ({ kind: "ok", list });

describe("decideHomeListings", () => {
  it("decideHomeListings_switchOff_offNoRead", async () => {
    const read = vi.fn(async () => ok(listOf(cards(3))));

    await expect(decideHomeListings({ enabled: false, page: 1, read })).resolves.toEqual({ kind: "off" });

    expect(read).not.toHaveBeenCalled();
  });

  it("decideHomeListings_countZero_emptyOnAnyPage", async () => {
    for (const page of [1, 2, 50]) {
      const read = async () => ok(listOf([]));

      await expect(decideHomeListings({ enabled: true, page, read }), String(page)).resolves.toEqual({ kind: "empty" });
    }
  });

  it("decideHomeListings_noCardsPastPageOne_pastEnd", async () => {
    await expect(
      decideHomeListings({ enabled: true, page: 3, read: async () => ok(listOf([], { count: 25 })) }),
    ).resolves.toEqual({ kind: "past-end", count: 25, countCapped: false });
    await expect(
      decideHomeListings({
        enabled: true,
        page: 50,
        read: async () => ok(listOf([], { count: 1000, countCapped: true })),
      }),
    ).resolves.toEqual({ kind: "past-end", count: 1000, countCapped: true });
  });

  it("decideHomeListings_cards_shownWithTotalPages", async () => {
    const cases: Array<[number, ReturnType<typeof listOf>, number]> = [
      [1, listOf(cards(3)), 1],
      [1, listOf(cards(20), { count: 20 }), 1],
      [1, listOf(cards(20), { count: 21, hasNext: true }), 2],
      [2, listOf(cards(20), { count: 57, hasNext: true }), 3],
      [50, listOf(cards(20), { count: 1000, countCapped: true }), 50],
    ];
    for (const [page, list, totalPages] of cases) {
      await expect(decideHomeListings({ enabled: true, page, read: async () => ok(list) }), String(list.count)).resolves.toEqual(
        { kind: "shown", page, totalPages, list },
      );
    }
  });

  it("decideHomeListings_failedRead_failedNeverEmpty", async () => {
    const reads: Array<[string, () => Promise<PublicListingsResult>]> = [
      ["a failed result", async () => ({ kind: "failed" })],
      ["a read that throws", async () => Promise.reject(new Error("read failed"))],
      ["page 1 with a count and no card", async () => ok(listOf([], { count: 3 }))],
    ];
    for (const [name, read] of reads) {
      await expect(decideHomeListings({ enabled: true, page: 1, read }), name).resolves.toEqual({ kind: "failed" });
    }
  });

  it("decideHomeListings_readsTheGivenPageOnce", async () => {
    const read = vi.fn(async () => ok(listOf(cards(2), { count: 142, hasNext: true })));

    await decideHomeListings({ enabled: true, page: 7, read });

    expect(read.mock.calls).toEqual([[7]]);
  });
});
