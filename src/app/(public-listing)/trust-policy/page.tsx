import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { publicEnv } from "@/config/public-env";
import { siteConfig } from "@/config/site";
import { TrustPolicySection } from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

// The trust policy page, /trust-policy (listing-detail E07-S3 spec E07S3-D15). One static page for every listing,
// built from build-time values only (E07S3-PL3): the web switch and the company contact. No params, cookie, header,
// search parameter or API call.
export const ensureStatic = "navigation";

/** The head of the root not-found answer (src/app/not-found.tsx), the title only (E07S3-PL8). */
const NOT_FOUND_METADATA: Metadata = { title: vi.NotFound.title };

/**
 * The site's own share images (src/app/opengraph-image.jpg, twitter-image.jpg), named again as the listing page names
 * them: a page that sets `openGraph` and `twitter` drops the file-based images of the root.
 */
const SITE_SHARE_IMAGES = { openGraph: "/opengraph-image.jpg", twitter: "/twitter-image.jpg" } as const;

export async function generateMetadata(): Promise<Metadata> {
  if (!publicEnv.listingPublicReadEnabled) return { ...NOT_FOUND_METADATA };
  const t = await getTranslations("ListingDetail");
  // A relative title, so the root template adds the site's suffix, and the site's name from its config: no brand word
  // is written here (E07S3-D22). No `robots`: the page is indexable on www.
  const title = t("trustPolicy.title");
  const description = t("trustPolicy.description");
  return {
    title,
    description,
    alternates: { canonical: "/trust-policy" },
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

export default async function TrustPolicyPage() {
  // The switch first, as on the listing page: with it off the route answers the root not-found page.
  if (!publicEnv.listingPublicReadEnabled) notFound();
  const t = await getTranslations("ListingDetail");
  return (
    <article className="mx-auto w-full max-w-page px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <TrustPolicySection contact={publicEnv.listingCompanyContact} t={t} />
    </article>
  );
}
