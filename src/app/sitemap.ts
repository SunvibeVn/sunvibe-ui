import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { isProductionSite } from "@/config/production-site";
import { publicEnv } from "@/config/public-env";
import { siteConfig } from "@/config/site";
import { listingPath, lookupSitemapEntries } from "@/features/listing-detail";

/**
 * sitemap.xml: the indexable public routes ([DEL-5] D-AI-2, W32/W33 plan Task G3). That is / alone while the public
 * listings are off, a static file as before; with them on also /trust-policy and every shown listing at its canonical
 * address (listing-detail E07-S4 spec E07S4-D12). The auth pages are English and sign-up is not open (SV-136), and
 * /list-with-us is noindex while it is on and a 404 while it is off. A route joins this list when it is indexable. Every
 * host but www is noindex and lists nothing (W35a plan D-10).
 *
 * With the listings on it is built per request, so a build never needs the API; the entries come from a stored lookup. A
 * failed lookup is not caught: a 500 is asked for again, a shorter list would tell a search engine the listings are gone.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isProductionSite(siteConfig.url)) return [];
  const at = (path: string) => new URL(path, siteConfig.url).href;
  if (!publicEnv.listingPublicReadEnabled) return [{ url: at("/") }];
  await connection();
  const listings = await lookupSitemapEntries();
  return [
    { url: at("/") },
    { url: at("/trust-policy") },
    ...listings.map((listing) => ({ url: at(listingPath(listing)), lastModified: listing.lastChangedAt })),
  ];
}
