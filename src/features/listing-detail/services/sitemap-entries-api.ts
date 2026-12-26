import "server-only";

import { serverEnv } from "@/config/env";
import { createPublicClient, toPublicResult } from "@/lib/api";
import { publicReadKeyHeader } from "@/lib/api/public-read-key";

/** What the sitemap uses of a shown listing: the parts of its address, and when its public data last changed. */
export type SitemapEntry = { code: string; urlWords: string; lastChangedAt: string };

/** One page of the feed, or the API's own 404: its public read is switched off (or it has no feed yet, E07S4-D12). */
export type SitemapEntriesResult =
  | { kind: "not-found" }
  | { kind: "page"; entries: SitemapEntry[]; nextAfterOrNull: string | null };

/** The longest a page of the feed may take (listing-detail E07-S4 spec E07S4-D12, A-2). */
export const SITEMAP_PAGE_TIMEOUT_MS = 10_000;

/** A listing code in its canonical form, the URL words' pattern (both as the detail's), and an instant in UTC. */
const CODE = /^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;
const URL_WORDS = /^([a-z0-9]+(-[a-z0-9]+)*)?$/;
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;

const isCode = (value: unknown): value is string => typeof value === "string" && CODE.test(value);

/** The characters of an instant up to its whole seconds ("2026-12-25T07:15:00"). */
const TO_THE_SECOND = 19;

/** Whether the text is a UTC instant that exists: Date.parse alone moves a 30 February into March. */
function isUtcInstant(value: unknown): value is string {
  if (typeof value !== "string" || !UTC_INSTANT.test(value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value.slice(0, TO_THE_SECOND));
}

/** The three fields the sitemap uses, or null when one of them cannot be used. */
function usableEntry(entry: unknown): SitemapEntry | null {
  if (!entry || typeof entry !== "object") return null;
  const { code, urlWords, lastChangedAt } = entry as Record<string, unknown>;
  if (!isCode(code) || typeof urlWords !== "string" || !URL_WORDS.test(urlWords) || !isUtcInstant(lastChangedAt)) return null;
  return { code, urlWords, lastChangedAt };
}

/** The page of an answer, or null when any part of it cannot be used: a cursor must be a code after the one asked with. */
function usablePage(body: unknown, afterOrNull: string | null): SitemapEntriesResult | null {
  if (!body || typeof body !== "object") return null;
  const { entries, nextAfter } = body as Record<string, unknown>;
  if (!Array.isArray(entries)) return null;
  if (nextAfter !== null && !(isCode(nextAfter) && (afterOrNull === null || nextAfter > afterOrNull))) return null;
  const usable = entries.map(usableEntry).filter((entry) => entry !== null);
  return usable.length === entries.length ? { kind: "page", entries: usable, nextAfterOrNull: nextAfter } : null;
}

/**
 * One page of the sitemap feed (listing-detail E07-S4 spec 4.1): the shown listings after the code `afterOrNull`, read
 * anonymously with the host's service key where it is set, without a visitor IP (a stored lookup cannot read the
 * request), and with redirects refused, so the key goes nowhere else. Only the API's 404 with the NOT_FOUND body means
 * "no feed"; any other answer, a time-out, or a page with one entry or a cursor that cannot be used throws one fixed error
 * that carries no server text, so a failure never reads as a shorter list.
 */
export async function readSitemapEntries(afterOrNull: string | null, timeoutMs: number): Promise<SitemapEntriesResult> {
  const client = createPublicClient({ baseUrl: serverEnv.apiBaseUrl, timeoutMs });
  const result = await toPublicResult(
    client.GET("/api/v1/public/listings/sitemap-entries", {
      params: { query: afterOrNull === null ? {} : { after: afterOrNull }, header: publicReadKeyHeader() },
      redirect: "manual",
    }),
  );
  if (result.ok) {
    const page = usablePage(result.data, afterOrNull);
    if (page) return page;
  } else if (result.kind === "http" && result.status === 404 && result.code === "NOT_FOUND") {
    return { kind: "not-found" };
  }
  throw new Error("sitemap read failed");
}
