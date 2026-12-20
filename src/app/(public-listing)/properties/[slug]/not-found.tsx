import type { Metadata } from "next";

import { NotFoundPanel } from "@/components/layout/not-found-panel";
import { publicEnv } from "@/config/public-env";
import vi from "@/i18n/messages/vi.json";

export const metadata: Metadata = { title: vi.ListingDetail.notFound.title };

/**
 * The not-found answer of a listing page (listing-detail E07-S1 spec BR-6, E07S1-D11): the switch off, a segment
 * without a code, or a listing the API does not show. It renders inside the group's site frame, whose SiteShell holds
 * the page's one `main`. Next keeps the status 404 and adds noindex. While the switch is on it also links to the search
 * page (listing-search E07-S8 spec 3.8, whose address it writes as the spec does: an import of the listing-search entry
 * would load that feature's client code on the listing route); the switch is a build-time value, so nothing here reads
 * the request.
 */
export default function ListingNotFound() {
  const search = publicEnv.listingPublicReadEnabled
    ? { href: "/rentals/long-term", label: vi.ListingSearch.notFound.searchLink }
    : undefined;
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <NotFoundPanel texts={vi.ListingDetail.notFound} lang="vi" search={search} />
    </div>
  );
}
