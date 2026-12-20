import { notFound, redirect } from "next/navigation";

import { publicEnv } from "@/config/public-env";
import { SEARCH_PATH, queryTextOf } from "@/features/listing-search";

// /rentals (listing-search E07-S8 spec 3.1; BR-1, BR-12; E07S8-D1): a temporary redirect (307) to the long-term rental
// search page with the query as it came; the not-found answer while the switch is off, before the query is read.
export const instant = false;

export default async function RentalsPage({ searchParams }: PageProps<"/rentals">) {
  if (!publicEnv.listingPublicReadEnabled) notFound();
  const query = queryTextOf(await searchParams);
  redirect(query ? `${SEARCH_PATH}?${query}` : SEARCH_PATH);
}
