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

const linkClass = "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink transition-colors motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const subscribe = () => () => {};
const readState = (): HintState => (readHint(documentJar) ? "signed-in" : "signed-out");
const serverState = (): HintState => "unknown";

/** "Log in" or "Account" in the site header, chosen in the browser from the sign-in hint cookie. */
export function UserMenuPanel() {
  const state = useSyncExternalStore(subscribe, readState, serverState);
  if (state === "unknown") {
    return <span aria-hidden className="inline-block size-11 animate-pulse rounded-control bg-surface-muted motion-reduce:animate-none" />;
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
