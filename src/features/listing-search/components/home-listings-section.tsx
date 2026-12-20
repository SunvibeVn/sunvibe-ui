import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { publicEnv } from "@/config/public-env";

import { HomeListingsList } from "./home-listings-list";

/** The id of the section's title, which names the section. */
const TITLE_ID = "home-listings-title";

/**
 * The home page section of shown listings (listing-search E07-S13 spec E07S13-D1, D4): nothing while the public switch is
 * off; else the titled section in the V9-19 look (marketing-landing home V9-19 spec 2.4), whose prerendered shell holds the title, the link to the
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
      className="mx-auto w-full max-w-site px-(--layout-gutter) pt-4 pb-2.5 tablet:pt-[22px]"
    >
      <h2 id={TITLE_ID} className="font-serif text-xl leading-[1.3] font-normal tracking-[-0.02em] text-ink tablet:text-[1.375rem]">
        {s("home.title")}
      </h2>
      <p className="mt-1 text-meta">
        <Link
          href="/trust-policy"
          className="inline-flex min-h-6 items-center text-link underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {s("home.trustLink")}
        </Link>
      </p>
      <Suspense fallback={<p className="py-[26px] text-body text-ink-muted">{s("home.loading")}</p>}>
        <HomeListingsList searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
