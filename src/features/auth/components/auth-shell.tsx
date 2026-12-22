import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { siteConfig } from "@/config/site";
import { AuthIllustration } from "./auth-illustration";

/** Split-screen layout for the sign-in pages: brand panel on large screens, form on the right. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-page">
      <aside className="relative hidden w-[44%] max-w-xl flex-col overflow-hidden bg-surface-muted p-10 text-ink lg:flex lg:border-r lg:border-line xl:p-14">
        <Link href="/" className="w-fit" aria-label={`${siteConfig.name} home`}>
          <Logo tone="image" />
        </Link>
        <div className="my-auto py-10">
          <h2 className="max-w-sm text-3xl font-semibold leading-tight tracking-tight">
            Property rentals, for owners and tenants.
          </h2>
          <AuthIllustration className="mt-10 w-full max-w-md" />
        </div>
        <p className="text-xs text-ink-muted">© 2026 {siteConfig.legalName}</p>
      </aside>

      <main id="top" className="flex flex-1 flex-col">
        <div className="px-4 pt-6 sm:px-8 lg:hidden">
          <Link href="/" aria-label={`${siteConfig.name} home`}>
            <Logo tone="image" />
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
          <div className="w-full max-w-md">{children}</div>
        </div>
        <p className="px-4 pb-6 text-center text-xs text-ink-muted sm:px-8">
          Need help?{" "}
          <a href={siteConfig.links.contact} className="font-medium text-link underline underline-offset-2 hover:decoration-2">
            {siteConfig.contactEmail}
          </a>
        </p>
      </main>
    </div>
  );
}
