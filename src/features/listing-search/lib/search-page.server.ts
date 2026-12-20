import "server-only";

import { headers } from "next/headers";
import { cache } from "react";

import { publicEnv } from "@/config/public-env";

import { readProvinceWards, readProvinces } from "../services/place-catalog-api";
import { readPublicListingSearch } from "../services/public-listings-api";

import { decideSearchPage } from "./search-page-flow";

/**
 * One opening of the search page (listing-search E07-S8 spec 3.3; E07S8-D5, D22): the real reads wired into
 * `decideSearchPage`, under one React `cache` keyed by the raw query text, so the page and its `generateMetadata` read
 * each source once. Wiring only: every rule is in search-page-flow.ts. The request's headers are read here, for the
 * list read's visitor IP, and nowhere in the route files.
 */
export const loadSearchPage = cache((queryText: string) =>
  decideSearchPage(queryText, {
    enabled: publicEnv.listingPublicReadEnabled,
    readProvinces,
    readWards: readProvinceWards,
    readList: async (query) => readPublicListingSearch(query, await headers()),
  }),
);
