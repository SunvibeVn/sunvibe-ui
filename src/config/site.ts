import { PRODUCTION_SITE_URL } from "@/config/production-site";
import { mailto } from "@/lib/utils/mailto";

const CONTACT_EMAIL = "admin@sunvibe.vn";

/**
 * The name people read everywhere (owner decision 2026-12-13, spelling 2026-12-19; SV-369). "Sunvibe" stays in internal
 * identifiers, the domain, e-mail addresses and the legal name; display-name.test.ts keeps it out of other texts.
 */
const DISPLAY_NAME = "43space";

export const siteConfig = {
  // The name the page frame shows: the logo or name of the header, footer, auth, workspace, 404 and error frames, and
  // the "{name} home" link.
  name: DISPLAY_NAME,
  // The tab-title suffix and the share card's siteName: the same name (D11-12).
  metadataName: DISPLAY_NAME,
  legalName: "SunVibe",
  // Root metadata, search results and share previews. [DEL-5] D-AI-1 (W32/W33 plan, Task G3): the field and the
  // audience only, no capability, city, price or legal status (SV-011, SV-180); the marketing-launch brief replaces it.
  // Literals, not next-intl messages: reading messages here would make the root metadata runtime data (known-issues
  // 2026-10-18); moving it is SV-155's copy work.
  title: "43space | Thuê và cho thuê bất động sản",
  description: "43space dành cho chủ nhà muốn cho thuê bất động sản và người đang tìm nơi để thuê.",
  // Any origin but www's is a test host: noindex, an empty sitemap and the test banner (W35a Task U1).
  url: process.env.NEXT_PUBLIC_SITE_URL ?? PRODUCTION_SITE_URL,
  locale: "vi_VN",
  // The original white asset is kept alongside the V9-19 script image.
  logo: "/images/brand/43space-logo-white.png",
  logoDark: "/images/brand/43space-logo-dark.png",
  contactEmail: CONTACT_EMAIL,
  links: {
    contact: mailto(CONTACT_EMAIL),
    waitlist: mailto(CONTACT_EMAIL, "43space Early Access Request"),
  },
} as const;
