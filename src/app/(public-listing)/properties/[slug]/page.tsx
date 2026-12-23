import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { publicEnv } from "@/config/public-env";
import { siteConfig } from "@/config/site";
import {
  ListingChecksSection,
  ListingContactPanel,
  ListingDescriptionSection,
  ListingSummarySection,
  ListingTermsSection,
  decideListingPage,
  listingMetadata,
  lookupListing,
} from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

// The public listing page, /properties/<words>-<code> (listing-detail E07-S1). The complete route is prerendered or
// regenerated from the cached lookup, never rendered per request (E07S1-P9); it reads only `params`, the web switch and
// that lookup: no cookie, header, session or search parameter. Only the placeholder is built ahead; every other code is
// generated on its first request (ADR-012 decision 5).
export const ensureStatic = "navigation";
export const instant = false;

export function generateStaticParams() {
  return [{ slug: "placeholder" }];
}

/** The head of the not-found answer: the title only (E07S1-P4: the metadata never calls notFound()). */
const NOT_FOUND_METADATA: Metadata = { title: vi.ListingDetail.notFound.title };

/**
 * The site's own share images (src/app/opengraph-image.jpg, twitter-image.jpg), named again: a page that sets `openGraph`
 * and `twitter` drops the file-based images of the root, so the page sets the site image's URL, with the size and the
 * text that Next reads from the files for the root's pages (spec G-2's fallback, BR-8). Never a listing image.
 */
const SHARE_IMAGE = { width: 1200, height: 630, alt: `${siteConfig.metadataName} logo` } as const;
const SITE_SHARE_IMAGES = {
  openGraph: { url: "/opengraph-image.jpg", ...SHARE_IMAGE },
  twitter: { url: "/twitter-image.jpg", ...SHARE_IMAGE },
} as const;

export async function generateMetadata({ params }: PageProps<"/properties/[slug]">): Promise<Metadata> {
  // The switch first, before params are touched (E07S1-D11 (1)).
  if (!publicEnv.listingPublicReadEnabled) return { ...NOT_FOUND_METADATA };
  const { slug } = await params;
  const outcome = await decideListingPage({
    enabled: publicEnv.listingPublicReadEnabled,
    segment: slug,
    lookup: lookupListing,
  });
  if (outcome.kind === "not-found") return { ...NOT_FOUND_METADATA };
  if (outcome.kind === "redirect") permanentRedirect(outcome.path);
  const t = await getTranslations("ListingDetail");
  const { title, description, canonicalPath } = listingMetadata(outcome.listing, t);
  // E07S1-D13: no `url` (it makes a dynamic route's metadata runtime data), only the site's share image (G-2), no
  // `robots` (indexable on www; other hosts keep their noindex header).
  return {
    title,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "website",
      siteName: siteConfig.metadataName,
      locale: siteConfig.locale,
      title,
      description,
      images: [SITE_SHARE_IMAGES.openGraph],
    },
    twitter: { card: "summary_large_image", title, description, images: [SITE_SHARE_IMAGES.twitter] },
  };
}

export default async function ListingPage({ params }: PageProps<"/properties/[slug]">) {
  // The switch first, before params are touched (E07S1-D11 (1)); the decision checks it again (U-1).
  if (!publicEnv.listingPublicReadEnabled) notFound();
  const { slug } = await params;
  const outcome = await decideListingPage({
    enabled: publicEnv.listingPublicReadEnabled,
    segment: slug,
    lookup: lookupListing,
  });
  if (outcome.kind === "not-found") notFound();
  if (outcome.kind === "redirect") permanentRedirect(outcome.path);
  const t = await getTranslations("ListingDetail");
  // E07S3-D13: the first screen, then group 10 (the contact, from build-time values, and the trust link), the terms,
  // the description, and what 43Space checked last. Server components only: no listing object reaches the browser.
  return (
    <article className="mx-auto flex w-full max-w-page flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <ListingSummarySection listing={outcome.listing} t={t} />
      <ListingContactPanel code={outcome.listing.code} contact={publicEnv.listingCompanyContact} t={t} />
      <ListingTermsSection listing={outcome.listing} t={t} />
      <ListingDescriptionSection listing={outcome.listing} t={t} />
      <ListingChecksSection listing={outcome.listing} t={t} />
    </article>
  );
}
