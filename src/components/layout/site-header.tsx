import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { buttonClass } from "@/components/ui/button";
import { headerNav } from "@/config/navigation";
import { siteConfig } from "@/config/site";

/**
 * Rules for every link and button inside the header, those of `actions` included (design-system-foundation spec 4.8):
 * the inverse focus outline on the brand surface, and a target of at least 44x44 below `sm` (24x24 from `sm`). They set
 * no display: a descendant rule would beat the `hidden` of the items that hide below `sm`.
 */
const DESCENDANTS = [
  "[&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-focus-inverse",
  "[&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-focus-inverse",
  "max-sm:[&_a]:min-h-11 max-sm:[&_a]:min-w-11 max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11",
  "sm:[&_a]:min-h-6 sm:[&_a]:min-w-6 sm:[&_button]:min-h-6 sm:[&_button]:min-w-6",
].join(" ");

/** `actions` are extra header items supplied by features, e.g. the auth user menu. */
export function SiteHeader({ actions }: { actions?: ReactNode }) {
  return (
    <header data-site-header className={`sticky top-0 z-50 bg-brand ${DESCENDANTS}`}>
      <nav className="mx-auto flex h-16 max-w-page items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" aria-label={`${siteConfig.name} home`} className="inline-flex items-center">
          <Logo tone="brand" size="lg" />
        </Link>
        <div className="flex items-center gap-4 md:gap-6">
          {headerNav.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="hidden text-small font-medium text-ink-inverse-muted transition-colors motion-reduce:transition-none hover:text-ink-inverse sm:inline-flex sm:items-center"
            >
              {link.label}
            </a>
          ))}
          {actions}
          <a href={siteConfig.links.waitlist} className={`${buttonClass({ variant: "inverse" })} px-4! py-2! max-sm:hidden`}>
            Get early access
          </a>
        </div>
      </nav>
    </header>
  );
}
