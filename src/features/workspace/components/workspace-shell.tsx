"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { RequireRole, RequireSession, englishSessionTexts, useSession, useSignOutHere } from "@/features/auth/client";
import { useRootMark } from "@/lib/use-root-mark";
import { pageRolesOf, workspaceNav } from "../lib/nav";
import { WORKSPACE_ROLES } from "../lib/routes";
import { WorkspaceDocument } from "./workspace-document";
import { WorkspaceNav } from "./workspace-nav";

/**
 * Client shell of every workspace page: session → workspace role → header, menu and the page's own roles → the page.
 * The workspace is English (C-41), so `RequireSession` gets the English session texts. The server layout renders it,
 * and the pages load their data in the browser after hydration (spec 5.2). The drafts follow the session through
 * `DraftSessionSync` in the root layout. `WorkspaceDocument` first loads the page again when the document came from
 * outside the workspace (SM-FE-06). Two gates (E06S4-D16): the frame admits the staff roles and the listing reviewer;
 * inside it each page admits the roles of `pageRolesOf`, so a reviewer-only user meets the 403 screen inside the
 * frame on every page but the two review pages.
 */
export function WorkspaceShell({ children }: { children: ReactNode }) {
  return (
    <WorkspaceDocument>
      <RequireSession texts={englishSessionTexts}>
        <RequireRole anyOf={WORKSPACE_ROLES}>
          <WorkspaceFrame>{children}</WorkspaceFrame>
        </RequireRole>
      </RequireSession>
    </WorkspaceDocument>
  );
}

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const t = useTranslations("Workspace");
  const { user } = useSession();
  const signOutHere = useSignOutHere();
  const pathname = usePathname();
  // Focus scrolled into view stops below the bar (globals.css).
  useRootMark("data-workspace-bar");
  // The drawer is open for the path it was opened on, so a navigation closes it without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const drawerOpen = openAt === pathname;
  const items = workspaceNav(user?.roles ?? []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Open: focus moves to the first link and Esc closes. Close: focus returns to the menu button.
  useEffect(() => {
    if (!drawerOpen) return;
    const button = menuButton.current;
    panel.current?.querySelector<HTMLElement>("a[href]")?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpenAt(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (button?.isConnected) button.focus();
    };
  }, [drawerOpen]);

  // aria-modal: keep Tab inside the panel while it is open.
  const keepFocusInside = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Tab") return;
    const links = panel.current?.querySelectorAll<HTMLElement>("a[href]");
    if (!links || links.length === 0) return;
    const first = links[0];
    const last = links[links.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <a
        href="#workspace-main"
        className="sr-only z-[60] rounded-md bg-white px-3 py-2 text-sm font-medium text-navy-950 focus:not-sr-only focus:absolute focus:left-2 focus:top-2"
      >
        {t("skipToContent")}
      </a>
      {/* White bar of the mockup (A-9): logo, "Workspace", the user's name and "Sign Out"; no link to the workspace itself. In a
          bar narrower than 16rem (a phone with the text at 200 %) "Sign Out" goes under the logo, in the same height, and the name takes what is left beside it. */}
      <header className="@container sticky top-0 z-50 border-b border-slate-200 bg-white">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 @max-[16rem]:grid @max-[16rem]:grid-cols-[auto_minmax(0,1fr)] @max-[16rem]:content-center @max-[16rem]:gap-x-2 @max-[16rem]:gap-y-0">
          <div className="flex min-w-0 items-center gap-3 @max-[16rem]:contents">
            <button
              ref={menuButton}
              type="button"
              onClick={() => setOpenAt(drawerOpen ? null : pathname)}
              aria-expanded={drawerOpen}
              aria-controls="workspace-drawer"
              aria-label={drawerOpen ? t("menu.close") : t("menu.open")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 @max-[16rem]:row-span-2 md:hidden"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                {drawerOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
            <Link
              href="/"
              aria-label={t("header.home")}
              className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 @max-[16rem]:justify-self-start"
            >
              <Logo compactBelowSm />
            </Link>
            <span className="hidden border-l border-slate-200 pl-3 text-sm font-medium text-slate-500 sm:inline">
              {t("title")}
            </span>
          </div>
          <div className="flex min-w-0 items-center gap-3 sm:gap-4 @max-[16rem]:justify-between @max-[16rem]:gap-2">
            {/* The full name stays readable when a long one is cut on a phone (C-43). */}
            <span title={user?.fullName} className="min-w-0 max-w-40 truncate text-sm font-semibold text-slate-900 sm:max-w-xs">
              {user?.fullName}
            </span>
            <button
              type="button"
              onClick={signOutHere}
              className="shrink-0 whitespace-nowrap rounded-lg px-2 py-2 @max-[16rem]:py-1 text-sm font-semibold text-violet-700 hover:bg-violet-50 hover:text-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
            >
              {t("header.signOut")}
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white p-4 md:block">
          <WorkspaceNav items={items} />
        </aside>
        {drawerOpen && (
          <div id="workspace-drawer" className="fixed inset-x-0 bottom-0 top-16 z-40 md:hidden">
            <button
              type="button"
              tabIndex={-1}
              aria-label={t("menu.close")}
              onClick={() => setOpenAt(null)}
              className="absolute inset-0 bg-navy-950/40"
            />
            <div
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-label={t("menu.label")}
              onKeyDown={keepFocusInside}
              className="relative h-full w-64 max-w-[85%] overflow-y-auto bg-white p-4 shadow-xl"
            >
              <WorkspaceNav items={items} onNavigate={() => setOpenAt(null)} />
            </div>
          </div>
        )}
        <main id="workspace-main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 focus:outline-none sm:px-6">
          <RequireRole anyOf={pageRolesOf(pathname)}>{children}</RequireRole>
        </main>
      </div>
    </div>
  );
}
