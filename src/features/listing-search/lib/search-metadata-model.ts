import type { Metadata } from "next";

import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { ListingSearchTranslate } from "../types";

import type { SearchPageOutcome } from "./search-page-flow";
import { appliedHref } from "./search-state";
import { searchTitle } from "./search-text";

/**
 * The head of a search page (listing-search E07-S8 spec 3.5; E07S8-D6): switch off, the not-found title; a redirect or
 * a failure, only `noindex`; a page with or without cards, the absolute title "<main title> | 43space" (the root
 * template would add another site name), the canonical address and `noindex, follow` until E07-S9 applies BR-10. No
 * description, Open Graph or structured data. It never throws and never redirects: the page redirects or throws.
 */
export function searchMetadata(outcome: SearchPageOutcome, s: ListingSearchTranslate, t: ListingDetailTranslate): Metadata {
  if (outcome.kind === "off") return { title: t("notFound.title") };
  if (outcome.kind === "redirect" || outcome.kind === "failed") return { robots: { index: false } };
  const { applied } = outcome;
  const title = searchTitle(applied.province, applied.wards, s, t);
  return {
    title: { absolute: s("search.pageTitle", { title }) },
    alternates: { canonical: appliedHref(applied, { page: applied.page }) },
    robots: { index: false, follow: true },
  };
}
