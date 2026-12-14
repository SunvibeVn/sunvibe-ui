import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { publicEnv } from "@/config/public-env";

import { HomeListingsList } from "./home-listings-list";

/** The id of the section's title, which names the section. */
const TITLE_ID = "home-listings-title";

/**
 * The home page section of shown listings (listing-search E07-S13 spec E07S13-D1, D4): nothing while the public switch is
 * off; else the titled section in the features section's style, whose prerendered shell holds the title, the link to the
 * trust policy page (listing-detail E07-S3 spec E07S3-D16; the page exists exactly while the switch is on) and the
 * loading sentence, and whose list waits for the address in a Suspense hole. The page passes `searchParams` without
 * awaiting them, so the shell never waits for the request.
 */
export async function HomeListingsSection({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!publicEnv.listingPublicReadEnabled) return null;
  const s = await getTranslations("ListingSearch");
  return (
    <section
      id="home-listings"
      aria-labelledby={TITLE_ID}
      className="border-t border-line bg-surface-muted py-20 sm:py-28"
    >
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <h2 id={TITLE_ID} className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {s("home.title")}
        </h2>
        <p className="mt-3 text-body">
          <Link
            href="/trust-policy"
            className="inline-flex min-h-6 items-center font-medium text-link underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {s("home.trustLink")}
          </Link>
        </p>
        <Suspense fallback={<p className="mt-6 text-body text-ink-muted">{s("home.loading")}</p>}>
          <HomeListingsList searchParams={searchParams} />
        </Suspense>
      </div>
    </section>
  );
}
