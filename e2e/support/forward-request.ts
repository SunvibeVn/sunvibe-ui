import type { APIResponse, Route } from "@playwright/test";

/** The one text of a forwarded request that gets no answer. */
export const FORWARD_FAILED = "A request that the test forwarded to the API got no answer (forwardRequest).";

/**
 * Sends the request of a `page.route` handler on to the API and returns the answer, for a test that changes or drops
 * it. Use this instead of `route.fetch()` (ESLint refuses the bare call): its error text is fixed (SV-418).
 */
export function forwardRequest(route: Pick<Route, "fetch">): Promise<APIResponse> {
  return route.fetch().catch(() => {
    throw new Error(FORWARD_FAILED);
  });
}
