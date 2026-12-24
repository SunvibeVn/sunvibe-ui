import "server-only";

import { headers } from "next/headers";
import { cache } from "react";

import { publicEnv } from "@/config/public-env";

import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import { readPublicListingSearch } from "../services/public-listings-api";

import { decideHomeCatalog, decideHomeListings } from "./home-listings-flow";
import { parseHomeSearch } from "./home-search-state";

// One opening of the home page is one load, shared by the form and the block (listing-search E07-S9 spec 3.5;
// E07S9-D9, P8, P14): the real reads wired into home-listings-flow.ts through React's `cache`, so each source is read
// once a request, and nothing is kept from one opening to the next. Wiring only: every rule is in the flow.

/** The catalog: the province list, then every ward list (no service key, no visitor IP: ADR-012 decision 4). */
export const loadHomeCatalog = cache(() => decideHomeCatalog({ readProvinces, readWards: readProvinceWards }));

/**
 * The block's state for the request's query text (`queryTextOf`, one cache key an opening): the switch, the catalog
 * above, and the list read with the request's headers for the service key's visitor IP.
 */
export const loadHomeListings = cache(async (queryText: string) => {
  const requestHeaders = await headers();
  return decideHomeListings({
    enabled: publicEnv.listingPublicReadEnabled,
    search: parseHomeSearch(queryText),
    readCatalog: loadHomeCatalog,
    read: (query) => readPublicListingSearch(query, requestHeaders),
  });
});
