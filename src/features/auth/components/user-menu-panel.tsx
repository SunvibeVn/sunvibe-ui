"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { UserIcon } from "@/components/icons";
import { AUTH_ROUTES } from "../constants";
import { documentJar, readHint } from "../session/browser-cookies";

// The header's sign-in item of the public listing pages (listing-detail E07-S1 spec E07S1-D19), which read nothing of
// the request: the server render and the prerendered shell hold the placeholder, the browser reads the sign-in hint
// cookie after hydration. Only a link choice: no fetch, no cookie write, no access decision (the hint is never
// authorization, auth-browser-session BR-8). The markup repeats `user-menu.tsx`, which this file cannot import: it
// sits over `hint.server.ts`.

type HintState = "unknown" | "signed-in" | "signed-out";

const linkClass = "inline-flex items-center gap-1.5 text-sm font-medium text-white transition-colors hover:text-white/70";

const subscribe = () => () => {};
const readState = (): HintState => (readHint(documentJar) ? "signed-in" : "signed-out");
const serverState = (): HintState => "unknown";

/** "Log in" or "Account" in the site header, chosen in the browser from the sign-in hint cookie. */
export function UserMenuPanel() {
  const state = useSyncExternalStore(subscribe, readState, serverState);
  if (state === "unknown") {
    return <span aria-hidden className="inline-block h-5 w-5 animate-pulse rounded bg-white/10" />;
  }
  return state === "signed-in" ? (
    <Link href={AUTH_ROUTES.account} className={linkClass}>
      <UserIcon size={22} />
      <span className="sr-only">Account</span>
    </Link>
  ) : (
    <Link href={AUTH_ROUTES.login} className={linkClass} aria-label="Log in">
      <UserIcon size={22} />
    </Link>
  );
}
