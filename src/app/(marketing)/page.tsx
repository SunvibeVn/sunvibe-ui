import type { Metadata } from "next";

import { publicEnv } from "@/config/public-env";
import { GuestOnly } from "@/features/auth/public";
import { HomeListingsSection, HomeSearchPanel, HomeSearchProvider } from "@/features/listing-search";
import { HeroSection, SearchSection, ServiceSection } from "@/features/marketing";

// Canonical "/" only while the public switch is on, so every ?page=n of the shown listings points to the home page;
// a build-time constant, so the shell does not wait for the request, and a switch-off build adds nothing
// (listing-search E07-S13 spec E07S13-D3).
export const metadata: Metadata = publicEnv.listingPublicReadEnabled ? { alternates: { canonical: "/" } } : {};

/**
 * The V9-19 home page (marketing-landing home V9-19 spec 2): hero, search section, service band, shown listings. The
 * provider of the home search's steps (listing-search E07-S9 spec 3.3, 6.1; E07S9-D10) is around the four sections, so
 * the form and the block's sort, clear and page links share one search in place.
 */
export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <HomeSearchProvider>
      <HeroSection />
      {/* The account line is for visitors only, decided from the sign-in hint inside the prerendered shell. The home form
          awaits the address in its own hole and decides there whether it shows (E07-S9 spec 3.2, 3.5). */}
      <SearchSection wrapAccount={(line) => <GuestOnly>{line}</GuestOnly>} form={<HomeSearchPanel searchParams={searchParams} />} />
      <ServiceSection />
      {/* The shown listings (E07S13-D1); searchParams are passed on unawaited, read inside the section's Suspense hole. */}
      <HomeListingsSection searchParams={searchParams} />
    </HomeSearchProvider>
  );
}
