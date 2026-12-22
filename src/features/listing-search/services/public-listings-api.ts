import "server-only";

import { serverEnv } from "@/config/env";
import { createPublicClient, toPublicResult } from "@/lib/api";
import { publicReadHeaders } from "@/lib/api/public-read-key";

import type { PublicListingList, PublicListingQuery, PublicListingsResult } from "../types";

/** An answer not received within this time is a failed read (listing-search BR-16, "không quá 10 giây"). */
const READ_TIMEOUT_MS = 10_000;

/** The API's page size and the count's cap (E07S13-D7). */
const PAGE_SIZE = 20;
const MAX_COUNT = 1000;

/** A listing code (TD- and two groups of four, no I, O, 0 or 1) and the URL words' pattern, as the detail's. */
const CODE = /^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;
const URL_WORDS = /^([a-z0-9]+(-[a-z0-9]+)*)?$/;

function usableCard(card: unknown): boolean {
  if (!card || typeof card !== "object") return false;
  const { code, urlWords } = card as Record<string, unknown>;
  return typeof code === "string" && CODE.test(code) && typeof urlWords === "string" && URL_WORDS.test(urlWords);
}

/**
 * Whether the answer can be shown for `page` (spec section 5): at most 20 cards, an integer count from 0 to 1,000, the
 * cap only with a count of 1,000, nothing with a count of 0, cards on page 1 when the count is not 0, and each card's
 * code and URL words in their patterns. Anything else is read as a failure, never as an empty or partial list.
 */
function usable(list: unknown, page: number): list is PublicListingList {
  if (!list || typeof list !== "object") return false;
  const { cards, count, countCapped, hasNext } = list as Record<string, unknown>;
  if (!Array.isArray(cards) || cards.length > PAGE_SIZE) return false;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > MAX_COUNT) return false;
  if (typeof countCapped !== "boolean" || typeof hasNext !== "boolean") return false;
  if (countCapped && count !== MAX_COUNT) return false;
  if (count === 0 && (cards.length > 0 || hasNext)) return false;
  if (page === 1 && count > 0 && cards.length === 0) return false;
  return cards.every(usableCard);
}

/**
 * One read of the list, made on the web server on every opening: anonymous (`credentials: "omit"`, no token, no
 * cookie), with the host's key and the visitor's IP where configured, and redirects refused (`redirect: "manual"`), so
 * a 3xx is a failed read and the key never reaches the address it names (listing-search E07-S8 E07S8-D17, P8;
 * SV-352 item 1). The client and the base URL are made at each call, never when the module loads. It never throws: an
 * API error, a 3xx, a time-out, a network failure or an answer it cannot use is `{ kind: "failed" }`, with nothing kept.
 */
async function readList(query: PublicListingQuery, requestHeaders: Headers): Promise<PublicListingsResult> {
  try {
    const client = createPublicClient({ baseUrl: serverEnv.apiBaseUrl, timeoutMs: READ_TIMEOUT_MS });
    const result = await toPublicResult(
      client.GET("/api/v1/public/listings", {
        params: { query, header: publicReadHeaders(requestHeaders) },
        redirect: "manual",
      }),
    );
    if (result.ok && usable(result.data, query.page ?? 1)) return { kind: "ok", list: result.data };
  } catch {
    // A missing base URL or a request that cannot be built: the same failure, and nothing of it is kept.
  }
  return { kind: "failed" };
}

/**
 * One page of the home list (listing-search E07-S13 spec section 5, E07S13-D4, D15): `page` alone, so its answers are
 * those of page n of the unfiltered search page (E07-S8 spec 3.7).
 */
export function readPublicListings(page: number, requestHeaders: Headers): Promise<PublicListingsResult> {
  return readList({ page }, requestHeaders);
}

/**
 * One page of the search page (listing-search E07-S8 spec 3.3, 4.1): the applied values only, as the page's decision
 * built them; the same key, visitor IP, checks and failure as the home read.
 */
export function readPublicListingSearch(query: PublicListingQuery, requestHeaders: Headers): Promise<PublicListingsResult> {
  return readList(query, requestHeaders);
}
