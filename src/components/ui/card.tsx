import Link from "next/link";
import type { ReactNode } from "react";

export type CardProps = {
  children: ReactNode;
  /** The outer element. */
  as?: "div" | "section" | "article" | "li";
  /** `default` on the page surface, `muted` on a section or a track. */
  tone?: "default" | "muted";
  /** md: p-4 sm:p-5; lg: p-6 sm:p-8; none: no padding. */
  padding?: "none" | "md" | "lg";
  /** The raised elevation, for the search card and the illustrative card of the home page. */
  raised?: boolean;
  /** The whole card is one link; only then does it have hover and focus states. */
  href?: string;
  /** Layout classes of the caller (spacing, width, display), on the outer element; never a colour. */
  className?: string;
};

const TONE = { default: "bg-surface", muted: "bg-surface-muted" };
const PADDING = { none: "", md: "p-4 sm:p-5", lg: "p-6 sm:p-8" };

/**
 * The shared card (design-system-foundation spec 4.6, DSF-D9). Each prop picks one class set. A card never shows a
 * success colour or icon to suggest a verified listing (BR-9).
 */
export function Card({
  children,
  as: Outer = "div",
  tone = "default",
  padding = "md",
  raised = false,
  href,
  className = "",
}: CardProps) {
  const look = ["rounded-card border border-line text-ink", TONE[tone], PADDING[padding], raised ? "shadow-raised" : ""]
    .filter(Boolean)
    .join(" ");

  if (href) {
    return (
      <Outer className={className || undefined}>
        <Link
          href={href}
          prefetch={false}
          className={`block ${look} transition-colors motion-reduce:transition-none hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`}
        >
          {children}
        </Link>
      </Outer>
    );
  }

  return <Outer className={`${look} ${className}`.trim()}>{children}</Outer>;
}
