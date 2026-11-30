import Image from "next/image";
import { siteConfig } from "@/config/site";

/**
 * The 43Space logo or name (design-system-foundation spec 4.7).
 * - `brand`: the owner's white image, only on a `bg-brand` surface (the site header and footer, DSF-D3). In forced
 *   colours the browser replaces that surface by the theme's background, so the image hides and the name shows as text.
 * - `dark`: the name as text in the brand green, on light surfaces (the workspace top bar among them).
 * - `light`: the name as white text on a dark surface that is not a brand surface (the auth panel).
 */
export function Logo({
  className = "",
  tone = "dark",
  size = "md",
  compactBelowSm = false,
}: {
  className?: string;
  tone?: "brand" | "dark" | "light";
  /** The image height of `brand`: h-8 (md) or h-9 (lg). */
  size?: "md" | "lg";
  /** A smaller name below `sm`, for a crowded bar; the link around it carries the name too. */
  compactBelowSm?: boolean;
}) {
  const nameSize = compactBelowSm ? "text-title sm:text-heading" : "text-heading";

  if (tone === "brand") {
    return (
      <span className={`inline-flex items-center ${className}`}>
        <Image
          src={siteConfig.logo}
          alt={siteConfig.name}
          width={640}
          height={223}
          className={`${size === "lg" ? "h-9" : "h-8"} w-auto text-ink-inverse forced-colors:hidden`}
        />
        <span className={`hidden font-semibold tracking-tight forced-colors:inline ${nameSize}`}>{siteConfig.name}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center font-semibold tracking-tight ${nameSize} ${
        tone === "light" ? "text-ink-inverse" : "text-brand"
      } ${className}`}
    >
      {siteConfig.name}
    </span>
  );
}
