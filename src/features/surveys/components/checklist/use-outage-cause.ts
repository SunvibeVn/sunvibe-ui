import { useState } from "react";

import { type SessionSnapshot, useSession } from "@/features/auth/client";

/** Why the session is out of reach; while a new try is on its way, still why the last one failed. */
export function useOutageCause(): SessionSnapshot["cause"] {
  const { status, cause } = useSession();
  const [last, setLast] = useState(cause);
  if (status === "unavailable" && cause !== last) setLast(cause);
  return status === "unavailable" ? cause : last;
}
