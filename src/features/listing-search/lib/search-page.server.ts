import "server-only";

import { headers } from "next/headers";
import { cache } from "react";

import { publicEnv } from "@/config/public-env";

import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import { readPublicListingSearch } from "../services/public-listings-api";

import { decideSearchPage, loadOncePerRequest } from "./search-page-flow";

/**
 * One opening of the search page (listing-search E07-S8 spec 3.3; E07S8-D5, D22, D26): the real reads wired into
 * `decideSearchPage`. The page and its `generateMetadata` share one load through React's `cache`, keyed by the raw query
 * text; after a redirect or a failure the head's second render takes the outcome kept for the request. So one opening
 * reads each source once, whatever it answers. Wiring only: every rule is in search-page-flow.ts. The request's headers
 * are read here, to know the request and for the list read's visitor IP, and nowhere in the route files.
 */
export const loadSearchPage = cache(async (queryText: string) => {
  const requestHeaders = await headers();
  return loadOncePerRequest(requestHeaders, queryText, () =>
    decideSearchPage(queryText, {
      enabled: publicEnv.listingPublicReadEnabled,
      readProvinces,
      readWards: readProvinceWards,
      readList: (query) => readPublicListingSearch(query, requestHeaders),
    }),
  );
});
