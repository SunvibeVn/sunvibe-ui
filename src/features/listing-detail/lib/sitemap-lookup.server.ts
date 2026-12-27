import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { readSitemapEntries, SITEMAP_PAGE_TIMEOUT_MS, type SitemapEntry } from "../services/sitemap-entries-api";

/**
 * The bounds of one walk (listing-detail E07-S4 spec, assumption A-2). 199 full pages of 250 are 49,750 listings, so the
 * file stays under the 50,000 addresses a sitemap may hold; above that ADR-012 decision 7 asks for an index.
 */
const MAX_PAGES = 199;
const WALK_TIMEOUT_MS = 45_000;

/**
 * Every shown listing, read page by page and stored as one (listing-detail E07-S4 spec E07S4-D12): tagged
 * `listing-sitemap` and `listings`, kept 5 minutes and at most 10, because a signal that never comes must not leave a
 * removed listing here longer (BR-10). The API's 404 on any page means its public read is off: no listing at all. A
 * page that fails, or a walk beyond its bounds, throws, and a thrown error is never stored: never a shorter list.
 */
export async function lookupSitemapEntries(): Promise<SitemapEntry[]> {
  "use cache";
  cacheTag("listing-sitemap", "listings");
  cacheLife({ revalidate: 300, expire: 600 });

  const deadline = Date.now() + WALK_TIMEOUT_MS;
  const entries: SitemapEntry[] = [];
  let afterOrNull: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    const result = await readSitemapEntries(afterOrNull, Math.min(SITEMAP_PAGE_TIMEOUT_MS, left));
    if (result.kind === "not-found") return [];
    entries.push(...result.entries);
    if (result.nextAfterOrNull === null) return entries;
    afterOrNull = result.nextAfterOrNull;
  }
  throw new Error("sitemap read failed");
}
