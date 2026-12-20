import type { Metadata } from "next";

import { publicEnv } from "@/config/public-env";
import { GuestOnly } from "@/features/auth/public";
import { HomeListingsSection, HomeSearchPanel } from "@/features/listing-search";
import { HeroSection, SearchSection, ServiceSection } from "@/features/marketing";

// Canonical "/" only while the public switch is on, so every ?page=n of the shown listings points to the home page;
// a build-time constant, so the shell does not wait for the request, and a switch-off build adds nothing
// (listing-search E07-S13 spec E07S13-D3).
export const metadata: Metadata = publicEnv.listingPublicReadEnabled ? { alternates: { canonical: "/" } } : {};

/** The V9-19 home page (marketing-landing home V9-19 spec 2): hero, search section, service band, shown listings. */
export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <HeroSection />
      {/* The account line is for visitors only, decided from the sign-in hint inside the prerendered shell. The place
          form decides at request time, in its own hole, whether it shows (listing-search E07-S8 spec 3.6). */}
      <SearchSection wrapAccount={(line) => <GuestOnly>{line}</GuestOnly>} form={<HomeSearchPanel />} />
      <ServiceSection />
      {/* The shown listings (E07S13-D1); searchParams are passed on unawaited, read inside the section's Suspense hole. */}
      <HomeListingsSection searchParams={searchParams} />
    </>
  );
}
