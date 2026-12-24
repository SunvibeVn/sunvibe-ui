import { getTranslations } from "next-intl/server";

import { publicEnv } from "@/config/public-env";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { appliedHomeSearch, homeAreaOptions } from "../lib/home-area-model";
import { parseHomeSearch } from "../lib/home-search-state";
import { loadHomeCatalog } from "../lib/home-search.server";
import { queryTextOf } from "../lib/search-state";
import type { ListingSearchTranslate } from "../types";

import { HomeSearchForm } from "./home-search-form";

/**
 * The home form's server part (listing-search E07-S8 spec 3.6, as E07-S9 spec 3.2 and 3.5 change it; US-10 AC-4, BR-12,
 * BR-14, BR-20; E07S9-D9): nothing and no read while the switch is off. Otherwise it awaits the address (so the
 * prerendered shell keeps the section's reserved box, and the page never waits for it), takes the catalog of the home
 * page's one load, and shows nothing when that is not read (a failed or empty province list, a failed ward list, no ward
 * at all). Else the form, with the options of "Khu vực" and the applied values. It never waits for the list.
 */
export async function HomeSearchPanel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!publicEnv.listingPublicReadEnabled) return null;
  const query = await searchParams;
  const catalog = await loadHomeCatalog();
  if (catalog.kind !== "ok") return null;
  const s: ListingSearchTranslate = await getTranslations("ListingSearch");
  const t: ListingDetailTranslate = await getTranslations("ListingDetail");
  const applied = appliedHomeSearch(parseHomeSearch(queryTextOf(query)), catalog.catalog);
  return <HomeSearchForm areas={homeAreaOptions(catalog.catalog, s, t)} applied={applied} />;
}
