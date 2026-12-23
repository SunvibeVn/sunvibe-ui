import { callApi, type ApiResult, type CallApi } from "@/features/auth/client";

import type { ListingCodeLookup } from "../types";

export type CodeLookupDeps = { callApi: CallApi };

const DEFAULT_DEPS: CodeLookupDeps = { callApi };

/**
 * GET the one listing of the caller's scope that a typed code or a pasted public link names (listing-detail US-12,
 * E07-S15b). The text goes as typed: the server owns its reading (E07S15b-D2), and it never goes in the address bar,
 * the history or any storage (E07S15b-D16).
 */
export function getListingCodeLookup(code: string, deps: CodeLookupDeps = DEFAULT_DEPS): Promise<ApiResult<ListingCodeLookup>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/listings/code-lookup", { params: { query: { code } } }));
}
