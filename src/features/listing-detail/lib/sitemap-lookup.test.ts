import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The stored walk over the sitemap feed (listing-detail E07-S4 spec E07S4-D12, A-2). Outside Next the "use cache"
// directive is a plain string, so the test sees the calls the directive's scope makes (as listing-lookup.test.ts).
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("../services/sitemap-entries-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/sitemap-entries-api")>()),
  readSitemapEntries: vi.fn(),
}));

import { cacheLife, cacheTag } from "next/cache";

import { readSitemapEntries, type SitemapEntry } from "../services/sitemap-entries-api";

import { lookupSitemapEntries } from "./sitemap-lookup.server";

const read = vi.mocked(readSitemapEntries);

const entry = (code: string): SitemapEntry => ({ code, urlWords: "can-ho", lastChangedAt: "2026-12-25T07:15:00Z" });
const feedPage = (codes: string[], nextAfterOrNull: string | null) =>
  ({ kind: "page", entries: codes.map(entry), nextAfterOrNull }) as const;

describe("lookupSitemapEntries", () => {
  beforeEach(() => {
    vi.mocked(cacheLife).mockReset();
    vi.mocked(cacheTag).mockReset();
    read.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sitemapLookup_tagsAndLife", async () => {
    read.mockResolvedValue(feedPage([], null));

    await expect(lookupSitemapEntries()).resolves.toEqual([]);

    // The signal's two tags; five minutes and ten, the safety net of BR-10 when no signal comes.
    expect(vi.mocked(cacheTag).mock.calls).toEqual([["listing-sitemap", "listings"]]);
    expect(vi.mocked(cacheLife).mock.calls).toEqual([[{ revalidate: 300, expire: 600 }]]);
  });

  it("sitemapLookup_walk_endsAtTheNullCursor", async () => {
    read
      .mockResolvedValueOnce(feedPage(["TD-2222-2222", "TD-3333-3333"], "TD-3333-3333"))
      .mockResolvedValueOnce(feedPage(["TD-4444-4444"], "TD-4444-4444"))
      .mockResolvedValueOnce(feedPage(["TD-5555-5555"], null));

    await expect(lookupSitemapEntries()).resolves.toEqual(
      ["TD-2222-2222", "TD-3333-3333", "TD-4444-4444", "TD-5555-5555"].map(entry),
    );

    expect(read.mock.calls.map(([after]) => after)).toEqual([null, "TD-3333-3333", "TD-4444-4444"]);
  });

  it("sitemapLookup_firstPageNotFound_noEntry", async () => {
    read.mockResolvedValue({ kind: "not-found" });

    await expect(lookupSitemapEntries()).resolves.toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  // The API's switch goes off between two pages: no listing at all, not the first page alone (E07S4-P10).
  it("sitemapLookup_secondPageNotFound_noEntry", async () => {
    read.mockResolvedValueOnce(feedPage(["TD-2222-2222"], "TD-2222-2222")).mockResolvedValueOnce({ kind: "not-found" });

    await expect(lookupSitemapEntries()).resolves.toEqual([]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("sitemapLookup_secondPageFails_failsAll", async () => {
    const failure = new Error("sitemap read failed");
    read.mockResolvedValueOnce(feedPage(["TD-2222-2222"], "TD-2222-2222")).mockRejectedValueOnce(failure);

    await expect(lookupSitemapEntries()).rejects.toBe(failure);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("sitemapLookup_cursorAfterPage199_fails", async () => {
    read.mockImplementation(async () => feedPage(["TD-2222-2222"], "TD-2222-2222"));

    await expect(lookupSitemapEntries()).rejects.toThrow(/^sitemap read failed$/);
    expect(read).toHaveBeenCalledTimes(199);

    // 199 pages that end are a whole sitemap.
    read.mockReset();
    read.mockImplementation(async () => feedPage(["TD-2222-2222"], read.mock.calls.length < 199 ? "TD-2222-2222" : null));
    await expect(lookupSitemapEntries()).resolves.toHaveLength(199);
  });

  it("sitemapLookup_deadline_failsAndShortensTheLastRead", async () => {
    vi.useFakeTimers();
    // Each page takes 9 seconds: at 36 seconds 9 are left, and at 45 no page is asked for any more.
    read.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(feedPage(["TD-2222-2222"], "TD-2222-2222")), 9_000)),
    );

    const outcome = lookupSitemapEntries().then(
      () => null,
      (thrown: unknown) => thrown,
    );
    await vi.advanceTimersByTimeAsync(45_000);

    expect(((await outcome) as Error).message).toBe("sitemap read failed");
    expect(read.mock.calls.map(([, timeoutMs]) => timeoutMs)).toEqual([10_000, 10_000, 10_000, 10_000, 9_000]);
  });
});
