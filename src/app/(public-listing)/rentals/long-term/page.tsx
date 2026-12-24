import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { publicEnv } from "@/config/public-env";
import {
  type SearchPageForms,
  SearchPageSection,
  loadSearchPage,
  queryTextOf,
  searchMetadata,
} from "@/features/listing-search";
import { SearchFilterForm, SearchSortForm, SearchTargetProvider } from "@/features/listing-search/client";

// The long-term rental search page, /rentals/long-term (listing-search E07-S8 spec 3.3, 3.5; E07S8-D4, D5). Rendered per
// request from its address: the switch first (the listing pages' switch), then one load of the address (the catalog
// and the list, through the feature's loader, which also reads the request headers), awaited before anything renders,
// so the reader gets one answer: the page, a move to a canonical page 1, or the error page on a failed read. The response
// is a 200 that has already begun by then; a redirect or a failure carries `noindex` (ADR-012 D12-14).
export const instant = false;

/** The page's two client forms and their provider, from the feature's client entry (only this route loads them). */
const SEARCH_FORMS: SearchPageForms = { Filter: SearchFilterForm, Sort: SearchSortForm, Target: SearchTargetProvider };

export async function generateMetadata({ searchParams }: PageProps<"/rentals/long-term">): Promise<Metadata> {
  const s = await getTranslations("ListingSearch");
  const t = await getTranslations("ListingDetail");
  // The switch first, before the query is read; the loader never throws, and the metadata never redirects.
  if (!publicEnv.listingPublicReadEnabled) return searchMetadata({ kind: "off" }, s, t);
  return searchMetadata(await loadSearchPage(queryTextOf(await searchParams)), s, t);
}

export default async function SearchPage({ searchParams }: PageProps<"/rentals/long-term">) {
  if (!publicEnv.listingPublicReadEnabled) notFound();
  const outcome = await loadSearchPage(queryTextOf(await searchParams));
  if (outcome.kind === "off") notFound();
  if (outcome.kind === "redirect") redirect(outcome.href);
  // A fixed message: nothing of the address or the read reaches the error page or the log.
  if (outcome.kind === "failed") throw new Error("The search page could not be read.");
  return <SearchPageSection outcome={outcome} forms={SEARCH_FORMS} />;
}
