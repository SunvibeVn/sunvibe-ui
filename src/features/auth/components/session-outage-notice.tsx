"use client";

import { useContext, useLayoutEffect } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fillSeconds, rateLimitSeconds } from "../lib/session-view";
import { KeepPageContext } from "../session/keep-page";
import { sessionStore } from "../session/session-store";
import { useSignOutHere } from "../session/sign-out-here";
import { useSession } from "../session/use-session";

/** The notice stays in sight over the page, so on a phone its buttons take one row. */
const PHONE_BUTTON = "max-md:px-3 max-md:py-2";

/**
 * For a page that holds work only it has (files on their way): while this is on screen, `RequireSession` leaves the page
 * where it is when the session cannot be restored for now (status `unavailable`: no answer, or one that neither
 * restores nor ends the session), instead of the block that replaces it (SV-191). This notice then says so in the page,
 * with the block's own texts and buttons; signed in, it shows nothing.
 * A session that is over still takes the page away. `className` places the notice.
 */
export function SessionOutageNotice({ className = "" }: { className?: string }) {
  const page = useContext(KeepPageContext);
  if (page === null) throw new Error("SessionOutageNotice must be used inside RequireSession");
  const { keep, texts } = page;
  const signOutHere = useSignOutHere();
  const snapshot = useSession();
  useLayoutEffect(() => keep(), [keep]);

  if (snapshot.status !== "unavailable" && snapshot.status !== "restoring") return null;
  const retrying = snapshot.status === "restoring";
  const waitSeconds = rateLimitSeconds(snapshot);
  return (
    <div className={`space-y-2 rounded-card border border-line bg-surface p-3 shadow-md ${className}`}>
      <Alert tone="error" title={texts.unavailableTitle}>
        <p>{texts.unavailableBody}</p>
        {waitSeconds !== null && <p className="mt-1">{fillSeconds(texts.rateLimited, waitSeconds)}</p>}
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className={PHONE_BUTTON} pending={retrying} onClick={() => void sessionStore.retry().catch(() => undefined)}>
          {retrying ? texts.loading : texts.retry}
        </Button>
        <Button variant="ghost" className={PHONE_BUTTON} onClick={signOutHere}>
          {texts.signOutHere}
        </Button>
      </div>
    </div>
  );
}
