import { notFound, redirect } from "next/navigation";

import { publicEnv } from "@/config/public-env";
import { SEARCH_PATH } from "@/features/listing-search";

// /rentals (listing-search E07-S8 spec 3.1; BR-1, BR-12; E07S8-D1): a temporary redirect to the long-term rental search
// page, decided during the prerender, so its status is a real 307 and a query in the address is dropped (ADR-012 D12-14
// (3)); the not-found answer while the switch is off.
export default function RentalsPage(): never {
  if (!publicEnv.listingPublicReadEnabled) notFound();
  redirect(SEARCH_PATH);
}
