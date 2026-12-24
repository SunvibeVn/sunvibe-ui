"use client";

import { useContext, useEffect, useLayoutEffect } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fillSeconds, rateLimitSeconds } from "../lib/session-view";
import { KeepPageContext } from "../session/keep-page";
import { sessionStore } from "../session/session-store";
import { useSignOutHere } from "../session/sign-out-here";
import { useSession } from "../session/use-session";

/** The notice stays in sight over the page, so on a phone its buttons take one row. */
const PHONE_BUTTON = "max-md:px-3 max-md:py-2";

const TRY_EVERY_MS = 60_000;
const TRY_GAP_MS = 30_000;

/**
 * Chooses "Try again" by itself while the server cannot be reached (survey-checklist AS-D8, which changes
 * auth-browser-session S-17): when the network is back, when the page comes into sight, and every 60 s in sight. Two such
 * tries are 30 s apart at least; a signal inside that time, or during a try, is served at its end. After a refusal only
 * the button tries. Returns the end of it.
 */
function tryByItself(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let status = "";
  let outageAt = 0;
  let notBefore = 0;
  let lastTryAt: number | null = null;
  let signalled = false;

  const look = (): void => {
    clearTimeout(timer);
    const now = Date.now();
    const snapshot = sessionStore.getSnapshot();
    const before = status;
    status = snapshot.status;
    if (status === "signed-in") lastTryAt = null;
    if (status === "signed-in" || snapshot.cause === "refused") signalled = false;
    if (snapshot.cause !== "unreachable") return;
    if (before !== status) {
      outageAt = now;
      notBefore = now + (snapshot.retryAfterSeconds ?? 0) * 1000;
    }
    if (document.visibilityState === "hidden") return;
    const byClock = (lastTryAt ?? outageAt) + TRY_EVERY_MS;
    const bySignal = lastTryAt === null ? now : lastTryAt + TRY_GAP_MS;
    const at = Math.max(signalled ? Math.min(byClock, bySignal) : byClock, notBefore);
    if (at > now) {
      timer = setTimeout(look, at - now);
      return;
    }
    signalled = false;
    lastTryAt = now;
    void sessionStore.retry().catch(() => undefined);
  };
  const signal = (): void => {
    signalled = document.visibilityState !== "hidden";
    look();
  };

  const unsubscribe = sessionStore.subscribe(look);
  window.addEventListener("online", signal);
  document.addEventListener("visibilitychange", signal);
  look();
  return () => {
    clearTimeout(timer);
    unsubscribe();
    window.removeEventListener("online", signal);
    document.removeEventListener("visibilitychange", signal);
  };
}

/**
 * For a page that holds work only it has (files on their way): while this is on screen, `RequireSession` leaves the page
 * where it is when the session cannot be restored for now (status `unavailable`: no answer, or one that neither
 * restores nor ends the session), instead of the block that replaces it (SV-191). This notice then says so in the page,
 * with the block's own texts and buttons; signed in, it shows nothing.
 * While it is on screen the session is also tried again without a press (`tryByItself`).
 * A session that is over still takes the page away. `className` places the notice.
 */
export function SessionOutageNotice({ className = "" }: { className?: string }) {
  const page = useContext(KeepPageContext);
  if (page === null) throw new Error("SessionOutageNotice must be used inside RequireSession");
  const { keep, texts } = page;
  const signOutHere = useSignOutHere();
  const snapshot = useSession();
  useLayoutEffect(() => keep(), [keep]);
  useEffect(tryByItself, []);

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
