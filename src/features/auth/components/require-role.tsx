"use client";

import type { ReactNode } from "react";
import { hasAnyRole } from "../lib/session-view";
import { useSession } from "../session/use-session";
import { Forbidden } from "./forbidden";

type RequireRoleProps = { anyOf: readonly string[]; children: ReactNode };

/**
 * Inside `RequireSession`: renders its children only for a user holding one of `anyOf` (a super admin also holds the
 * admin role, auth-roles BR-4). Anyone else gets the 403 screen and stays signed in. The API still checks the roles of
 * every call. `RequireSession` alone decides when a page leaves the screen: a page it keeps during an outage (SV-191)
 * stays here too, for the user it was shown to.
 */
export function RequireRole({ anyOf, children }: RequireRoleProps) {
  const { user } = useSession();
  if (!user) return null;
  if (!hasAnyRole(user.roles, anyOf)) return <Forbidden />;
  return children;
}
