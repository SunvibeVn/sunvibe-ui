import type { Metadata } from "next";

import { NotFoundPanel } from "@/components/layout/not-found-panel";
import { publicEnv } from "@/config/public-env";
import vi from "@/i18n/messages/vi.json";

export const metadata: Metadata = { title: vi.ListingDetail.notFound.title };

/**
 * The not-found answer of the /rentals pages (listing-search E07-S8 spec 3.1, 3.8; E07S8-D16): the switch off, or
 * /rentals/short-term, which shows nothing in this slice. The listing's own words (listing-detail BR-6) inside the
 * group's site frame, with the search link only while the switch is on, its address written as spec 3.8 writes it (no
 * feature entry is imported here); the switch is a build-time value, so nothing here reads the request.
 */
export default function RentalsNotFound() {
  const search = publicEnv.listingPublicReadEnabled
    ? { href: "/rentals/long-term", label: vi.ListingSearch.notFound.searchLink }
    : undefined;
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <NotFoundPanel texts={vi.ListingDetail.notFound} lang="vi" search={search} />
    </div>
  );
}
