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

/**
 * Whether the build offers sign-up (SV-136, SV-140; auth-email-access hardening spec 5.1): a production build is closed
 * unless the value is exactly "true"; next dev and tests are open unless it is exactly "false". This only shows or hides:
 * it closes nothing at the API.
 */
export function resolveSignUpOpen(value: string | undefined, production: boolean): boolean {
  return production ? value === "true" : value !== "false";
}

/** The company's contact on the listing page (listing-detail E07S3-D12, D20): a channel, its staffed hours, a number. */
export type ListingCompanyContact = {
  channel: string;
  hours: string;
  /** The number a "Gọi 43space" link dials: the channel's digits, or null when the deployer gives none. */
  telOrNull: string | null;
};

/** The longest channel or hours text, in UTF-16 units. */
const CONTACT_TEXT_MAX = 40;
const CONTROL_CHARACTER = /\p{Cc}/u;
const DIALABLE = /^\+?[0-9]{8,15}$/;
/** What the channel's text may hold around its digits: spaces, dots, dashes and parentheses. */
const CHANNEL_SEPARATORS = /[\s.\-()]/g;

/** The build error of an invalid value: it names the variable, never the value. */
function invalidVariable(name: string): Error {
  return new Error(`Invalid environment variable: ${name}`);
}

/** A trimmed contact text, or null when it is empty. */
function contactText(value: string | undefined, name: string): string | null {
  const text = value?.trim() ?? "";
  if (text === "") return null;
  if (text.length > CONTACT_TEXT_MAX || CONTROL_CHARACTER.test(text)) throw invalidVariable(name);
  return text;
}

/**
 * The contact the listing page shows (E07S3-D12): null unless the channel and the hours are both set. The number to dial
 * must be 8 to 15 digits, with an optional leading +, and equal the channel without its separators; a number without a
 * channel is invalid too.
 */
export function resolveListingCompanyContact(
  channel: string | undefined,
  hours: string | undefined,
  tel: string | undefined,
): ListingCompanyContact | null {
  const channelText = contactText(channel, "NEXT_PUBLIC_LISTING_COMPANY_CHANNEL");
  const hoursText = contactText(hours, "NEXT_PUBLIC_LISTING_COMPANY_HOURS");
  const telText = tel?.trim() ?? "";
  if (
    telText !== "" &&
    (!DIALABLE.test(telText) || channelText?.replace(CHANNEL_SEPARATORS, "") !== telText)
  ) {
    throw invalidVariable("NEXT_PUBLIC_LISTING_COMPANY_TEL");
  }
  if (channelText === null || hoursText === null) return null;
  return { channel: channelText, hours: hoursText, telOrNull: telText === "" ? null : telText };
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
  /**
   * Whether the sign-up pages have their forms and other pages link to them. A value set at build time is inlined; set it
   * there and nowhere else, or the server and the browser may read different ones.
   */
  get signUpOpen() {
    return resolveSignUpOpen(process.env.NEXT_PUBLIC_AUTH_SIGNUP_OPEN, isProduction);
  },
  /** The company's contact on the listing page, or null (E07S3-D12); inlined at build time, an invalid value throws. */
  get listingCompanyContact() {
    return resolveListingCompanyContact(
      process.env.NEXT_PUBLIC_LISTING_COMPANY_CHANNEL,
      process.env.NEXT_PUBLIC_LISTING_COMPANY_HOURS,
      process.env.NEXT_PUBLIC_LISTING_COMPANY_TEL,
    );
  },
};
