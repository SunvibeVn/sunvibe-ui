import "server-only";

import { serverEnv } from "@/config/env";
import { createPublicClient, toPublicResult } from "@/lib/api";
import { publicReadHeaders } from "@/lib/api/public-read-key";

import type { PublicListingList, PublicListingsResult } from "../types";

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
 * One page of the home list, read on the web server on every opening (listing-search E07-S13 spec section 5,
 * E07S13-D4, D15): anonymous (`credentials: "omit"`, no token, no cookie), with the host's key and the visitor's IP
 * where configured. The client and the base URL are made at each call, never when the module loads. It never throws:
 * an API error, a time-out, a network failure or an answer it cannot use is `{ kind: "failed" }`, with nothing kept.
 */
export async function readPublicListings(page: number, requestHeaders: Headers): Promise<PublicListingsResult> {
  try {
    const client = createPublicClient({ baseUrl: serverEnv.apiBaseUrl, timeoutMs: READ_TIMEOUT_MS });
    const result = await toPublicResult(
      client.GET("/api/v1/public/listings", {
        params: { query: { page }, header: publicReadHeaders(requestHeaders) },
      }),
    );
    if (result.ok && usable(result.data, page)) return { kind: "ok", list: result.data };
  } catch {
    // A missing base URL or a request that cannot be built: the same failure, and nothing of it is kept.
  }
  return { kind: "failed" };
}
