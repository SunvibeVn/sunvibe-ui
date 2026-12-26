import "server-only";

import { serverEnv } from "@/config/env";
import { createPublicClient, toPublicResult } from "@/lib/api";
import { publicReadKeyHeader } from "@/lib/api/public-read-key";

import type { ListingLookupResult } from "../types";

/** The read waits at most this long: the page's status waits for it (listing-detail E07-S1 spec A-2). */
const READ_TIMEOUT_MS = 10_000;

/** The pattern of the answer's URL words (spec A-5). */
const URL_WORDS = /^([a-z0-9]+(-[a-z0-9]+)*)?$/;

/**
 * The anonymous read of one listing by its canonical upper-case code (E07S1-D10): no token, no cookie, no visitor IP
 * (a stored lookup cannot read the request); the host's service key where it is set, as a plain header, because the
 * contract's operation does not name it (E07S4-D13). Only the API's 404 with the NOT_FOUND body means "no listing"; any
 * other answer, a 3xx included (never followed, so the key goes nowhere else), a time-out or a body that is not the asked
 * listing throws one fixed error that carries no server text, so a failure never reads as "no listing". The base URL is
 * read on each call, never when the module loads (E07S1-P7).
 */
export async function readPublicListing(code: string): Promise<ListingLookupResult> {
  const client = createPublicClient({ baseUrl: serverEnv.apiBaseUrl, timeoutMs: READ_TIMEOUT_MS });
  const result = await toPublicResult(
    client.GET("/api/v1/public/listings/{code}", {
      params: { path: { code } },
      headers: publicReadKeyHeader(),
      redirect: "manual",
    }),
  );
  if (result.ok) {
    const listing = result.data;
    if (listing && listing.code === code && typeof listing.urlWords === "string" && URL_WORDS.test(listing.urlWords)) {
      return { kind: "found", listing };
    }
  } else if (result.kind === "http" && result.status === 404 && result.code === "NOT_FOUND") {
    return { kind: "not-found" };
  }
  throw new Error("listing read failed");
}
