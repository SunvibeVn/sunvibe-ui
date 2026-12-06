import type { Metadata } from "next";

import { NotFoundPanel } from "@/components/layout/not-found-panel";
import vi from "@/i18n/messages/vi.json";

export const metadata: Metadata = { title: vi.ListingDetail.notFound.title };

/**
 * The not-found answer of a listing page (listing-detail E07-S1 spec BR-6, E07S1-D11): the switch off, a segment
 * without a code, or a listing the API does not show. It renders inside the group's site frame, whose SiteShell holds
 * the page's one `main`. Next keeps the status 404 and adds noindex.
 */
export default function ListingNotFound() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <NotFoundPanel texts={vi.ListingDetail.notFound} lang="vi" />
    </div>
  );
}
