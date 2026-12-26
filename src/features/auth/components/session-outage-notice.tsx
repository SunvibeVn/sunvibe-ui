"use client";

import { useContext, useEffect, useLayoutEffect, useState } from "react";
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
/** The longest wait of a browser timer; it fires a longer one at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** When a page last tried by itself in this outage, on the monotonic clock: another page goes on from there. */
let lastTryAt: number | null = null;

/**
 * Chooses "Try again" by itself while the server cannot be reached (survey-checklist AS-D8, which changes
 * auth-browser-session S-17): when the network is back, when the page comes into sight, and every 60 s in sight. Two such
 * tries are 30 s apart at least; a signal inside that time, during a try, or during the refresh that then failed, is served
 * at its end. After a refusal only the button tries. Returns the end of it.
 */
function tryByItself(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let status = "";
  let outageAt = 0;
  let notBefore = 0;
  let signalAt: number | null = null;

  /**
   * `fromStore`: the store is telling its listeners. No try starts inside that: a call that waited for the last try has
   * not read the outage yet, and would take the new "restoring" for a session that is over.
   */
  const look = (fromStore = false): void => {
    clearTimeout(timer);
    const now = performance.now();
    const snapshot = sessionStore.getSnapshot();
    const before = status;
    status = snapshot.status;
    if (status === "signed-in") lastTryAt = null;
    if (snapshot.cause === "refused") signalAt = null;
    if (snapshot.cause !== "unreachable") return;
    if (before !== status) {
      outageAt = now;
      notBefore = now + (snapshot.retryAfterSeconds ?? 0) * 1000;
      // A signal from long before this outage says nothing about it.
      if (signalAt !== null && now - signalAt > TRY_EVERY_MS) signalAt = null;
    }
    if (document.visibilityState === "hidden") return;
    const byClock = (lastTryAt ?? outageAt) + TRY_EVERY_MS;
    // A signal from before the outage came while a refresh was on its way: that refresh was the try.
    const early = signalAt !== null && signalAt < outageAt;
    const bySignal = lastTryAt !== null ? lastTryAt + TRY_GAP_MS : early ? outageAt + TRY_GAP_MS : now;
    const at = Math.max(signalAt !== null ? Math.min(byClock, bySignal) : byClock, notBefore);
    if (at > now || fromStore) {
      timer = setTimeout(look, Math.min(LONGEST_TIMER_MS, Math.max(0, at - now)));
      return;
    }
    signalAt = null;
    lastTryAt = now;
    void sessionStore.retry().catch(() => undefined);
  };
  const signal = (): void => {
    signalAt = document.visibilityState === "hidden" ? null : performance.now();
    look();
  };

  const unsubscribe = sessionStore.subscribe(() => look(true));
  window.addEventListener("online", signal);
  document.addEventListener("visibilitychange", signal);
  look(true);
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
 * A session that is over still takes the page away. The page places the notice (`StickyNotice`).
 */
export function SessionOutageNotice() {
  const page = useContext(KeepPageContext);
  if (page === null) throw new Error("SessionOutageNotice must be used inside RequireSession");
  const { keep, texts } = page;
  const signOutHere = useSignOutHere();
  const snapshot = useSession();
  useLayoutEffect(() => keep(), [keep]);
  useEffect(tryByItself, []);
  // Only a try that the person chose makes the button busy: an automatic one would take the keyboard focus from it.
  const [chosen, setChosen] = useState(false);
  const tryAgain = () => {
    setChosen(true);
    void sessionStore
      .retry()
      .catch(() => undefined)
      .finally(() => setChosen(false));
  };

  // During an automatic try the wait stays: a line that goes and comes back is read out again (SV-479).
  const [lastWait, setLastWait] = useState<number | null>(null);
  const named = rateLimitSeconds(snapshot);
  if (snapshot.status !== "restoring" && named !== lastWait) setLastWait(named);

  if (snapshot.status !== "unavailable" && snapshot.status !== "restoring") return null;
  const retrying = chosen && snapshot.status === "restoring";
  const waitSeconds = snapshot.status === "unavailable" ? named : retrying ? null : lastWait;
  return (
    <div className="space-y-2 rounded-card border border-line bg-surface p-3 shadow-md">
      <Alert tone="error" title={texts.unavailableTitle}>
        <p>{texts.unavailableBody}</p>
        {waitSeconds !== null && <p className="mt-1">{fillSeconds(texts.rateLimited, waitSeconds)}</p>}
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className={PHONE_BUTTON} pending={retrying} onClick={tryAgain}>
          {retrying ? texts.loading : texts.retry}
        </Button>
        <Button variant="ghost" className={PHONE_BUTTON} onClick={signOutHere}>
          {texts.signOutHere}
        </Button>
      </div>
    </div>
  );
}
