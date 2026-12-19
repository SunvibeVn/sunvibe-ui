import Image from "next/image";
import { siteConfig } from "@/config/site";

/**
 * The 43space identity (V9-19 spec 4.3).
 * The script image has a text fallback in forced colours. The text tones serve light and dark surfaces.
 */
export function Logo({
  className = "",
  tone = "dark",
  size = "md",
  imageSizeClassName,
  compactBelowSm = false,
}: {
  className?: string;
  tone?: "image" | "dark" | "light";
  /** The default image height: h-8 (md) or h-9 (lg). */
  size?: "md" | "lg";
  imageSizeClassName?: string;
  /** A smaller name below `sm`, for a crowded bar; the link around it carries the name too. */
  compactBelowSm?: boolean;
}) {
  const nameSize = compactBelowSm ? "text-title sm:text-heading" : "text-heading";

  if (tone === "image") {
    const dimensions = imageSizeClassName ?? (size === "lg" ? "h-9 w-auto" : "h-8 w-auto");
    return (
      <span className={`inline-flex items-center ${className}`}>
        <Image
          src={siteConfig.logoDark}
          alt={siteConfig.name}
          width={1342}
          height={440}
          className={`${dimensions} forced-colors:hidden`}
        />
        <span className={`hidden font-semibold tracking-tight forced-colors:inline ${nameSize}`}>{siteConfig.name}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center font-semibold tracking-tight ${nameSize} ${
        tone === "light" ? "text-ink-inverse" : "text-ink"
      } ${className}`}
    >
      {siteConfig.name}
    </span>
  );
}
