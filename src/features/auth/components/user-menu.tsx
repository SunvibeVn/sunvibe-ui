import Link from "next/link";
import { Suspense } from "react";
import { UserIcon } from "@/components/icons";
import { AUTH_ROUTES } from "../constants";
import { hasSignInHint } from "../session/hint.server";

const linkClass = "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink transition-colors motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** "Log in" or "Account" in the site header. Reads the sign-in hint cookie only, so it never calls the backend. */
export function UserMenu() {
  return (
    <Suspense fallback={<span aria-hidden className="inline-block size-11 animate-pulse rounded-control bg-surface-muted motion-reduce:animate-none" />}>
      <UserMenuLink />
    </Suspense>
  );
}

/** Exported for its render test only (W34 Task I2): jsdom cannot render an async component, the test awaits it. */
export async function UserMenuLink() {
  return (await hasSignInHint()) ? (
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
