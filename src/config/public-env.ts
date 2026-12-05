// Browser-visible settings. NEXT_PUBLIC_* must be read literally so Next.js inlines them.
const isProduction = process.env.NODE_ENV === "production";

/**
 * The public API origin: required and https in production (the owner's data must not travel in clear),
 * the local API otherwise.
 */
export function resolvePublicApiUrl(value: string | undefined, production: boolean): string {
  if (production) {
    if (!value) throw new Error("Missing environment variable: NEXT_PUBLIC_API_URL");
    if (!value.startsWith("https://")) throw new Error("NEXT_PUBLIC_API_URL must start with https:// in production");
    return value;
  }
  return value || "http://localhost:8081";
}

/**
 * The public listing pages' switch (listing-detail BR-14, E07S1-D6): a production build is off unless the value is
 * exactly "true"; next dev and tests are on unless it is exactly "false".
 */
export function resolveListingPublicRead(value: string | undefined, production: boolean): boolean {
  return production ? value === "true" : value !== "false";
}

export const publicEnv = {
  /** Origin of the public API that the browser calls directly (ADR-001, ADR-008). */
  get apiUrl() {
    return resolvePublicApiUrl(process.env.NEXT_PUBLIC_API_URL, isProduction);
  },
  /** Whether the public listing pages answer at all (listing-detail BR-14); inlined at build time. */
  get listingPublicReadEnabled() {
    return resolveListingPublicRead(process.env.NEXT_PUBLIC_LISTING_PUBLIC_READ_ENABLED, isProduction);
  },
};
