import type { ReactNode } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { AuthModeSwitch, AuthPanelCopy } from "./auth-mode";

/** Site header above a centered card for the log in and sign up pages: brand panel on the left, form on the right. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-page">
      <SiteHeader />
      <div className="relative flex flex-1 items-center justify-center px-4 py-8 sm:px-8">
        <div className="relative w-full max-w-4xl">
          <div className="overflow-hidden rounded-card border border-line bg-surface shadow-raised lg:grid lg:grid-cols-[45%_1fr]">
            <aside className="relative bg-surface-muted px-6 pb-8 pt-7 text-ink sm:px-10 lg:flex lg:flex-col lg:justify-center lg:px-12 lg:py-12">
              <AuthPanelCopy />
              <AuthModeSwitch className="mt-6 flex lg:hidden" />
            </aside>

            <main id="top" className="flex flex-col justify-center px-6 py-8 sm:px-10 lg:px-12">
              <div className="w-full sm:w-4/5 sm:mx-auto">{children}</div>
            </main>
          </div>

          <AuthModeSwitch className="absolute left-[45%] top-1/2 hidden -translate-x-1/2 -translate-y-1/2 lg:flex lg:flex-col" />
        </div>
      </div>
    </div>
  );
}
