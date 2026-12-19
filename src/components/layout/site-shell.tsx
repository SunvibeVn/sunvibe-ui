import type { ReactNode } from "react";

import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

type SiteShellProps = {
  headerActions?: ReactNode;
  children: ReactNode;
  language?: "vi" | "en";
  publicBaseText?: boolean;
};

/** Header, main and footer of the site. Features supply the header actions. */
export function SiteShell({ headerActions, children, language = "vi", publicBaseText = false }: SiteShellProps) {
  return (
    <div id="top" className="flex min-h-screen flex-col bg-page font-sans text-ink">
      <SiteHeader actions={headerActions} />
      <main className={publicBaseText ? "flex-1 text-public" : "flex-1"}>
        {children}
      </main>
      <SiteFooter language={language} />
    </div>
  );
}
