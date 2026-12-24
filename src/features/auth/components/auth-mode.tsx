"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { publicEnv } from "@/config/public-env";
import { AUTH_ROUTES } from "../constants";

const MODES = {
  [AUTH_ROUTES.login]: {
    title: "WELCOME!",
    text: "Log in or create a new account to enjoy a safe, simple experience.",
  },
  [AUTH_ROUTES.signUp]: {
    title: "GET STARTED!",
    text: "Create your account in a few simple steps.",
  },
} as const;

/** The panel's copy where there is no mode. */
const WELCOME = { title: "WELCOME!", text: "Property rentals, for owners and tenants." };
/** The log-in copy while the build has sign-up closed: it invites nobody to create an account (SV-136). */
const LOG_IN_ONLY = { title: "WELCOME!", text: "Log in to enjoy a safe, simple experience." };

type Mode = keyof typeof MODES;

/** The mode of the current page; the sign-up steps (`/sign-up/verify`, ...) count as sign-up. */
function useMode(): Mode | undefined {
  const pathname = usePathname();
  return (Object.keys(MODES) as Mode[]).find((mode) => pathname === mode || pathname.startsWith(`${mode}/`));
}

function panelCopy(mode: Mode | undefined): { title: string; text: string } {
  if (!mode) return WELCOME;
  if (publicEnv.signUpOpen) return MODES[mode];
  return mode === AUTH_ROUTES.login ? LOG_IN_ONLY : WELCOME;
}

/** The switch stands on the pages that have a mode, while the build has sign-up open. */
function hasSwitch(mode: Mode | undefined): mode is Mode {
  return mode !== undefined && publicEnv.signUpOpen;
}

/** Title and copy in the brand panel. Falls back to a generic welcome on other auth pages. */
export function AuthPanelCopy() {
  const mode = useMode();
  const copy = panelCopy(mode);

  return (
    // The floating switch reaches 50px into the panel at `lg`, whose own padding is 48px: 20px more keeps the copy clear of
    // it (SV-383).
    <div className={hasSwitch(mode) ? "lg:pr-5" : undefined}>
      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{copy.title}</h2>
      <p className="mt-2 max-w-xs text-sm leading-relaxed text-ink-muted">{copy.text}</p>
    </div>
  );
}

/**
 * Log in / Sign up toggle. Renders nothing on auth pages that are not a login or sign-up page, nor anywhere while the
 * build has sign-up closed.
 */
export function AuthModeSwitch({ className = "" }: { className?: string }) {
  const mode = useMode();
  if (!hasSwitch(mode)) return null;

  const items = [
    { href: AUTH_ROUTES.login, label: "LOG IN", value: AUTH_ROUTES.login },
    { href: AUTH_ROUTES.signUp, label: "SIGN UP", value: AUTH_ROUTES.signUp },
  ];

  return (
    <nav aria-label="Choose log in or sign up" className={`gap-1 rounded-control border border-line-strong bg-surface p-1.5 shadow-raised ${className}`}>
      {items.map((item) => {
        const active = item.value === mode;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-control px-4 py-2.5 text-center text-xs font-semibold tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
              active ? "bg-primary text-ink-inverse" : "text-ink-muted hover:text-ink"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
