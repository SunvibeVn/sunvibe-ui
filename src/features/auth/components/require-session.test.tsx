import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, type ReactNode, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import { englishSessionTexts } from "../lib/english-session-texts";

// The edge only: the calls that set, read or clear the refresh cookie. The session store and the cookies are real.
const { api } = vi.hoisted(() => ({ api: { refreshUnlocked: vi.fn(), logoutUnlocked: vi.fn(), logout: vi.fn() } }));
vi.mock("../session/session-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../session/session-api")>()),
  sessionApi: api,
}));

import { callApi } from "../session/api-client";
import { clearLogoutPending, documentJar, writeHint } from "../session/browser-cookies";
import { sessionStore } from "../session/session-store";

import { RequireRole } from "./require-role";
import { RequireSession } from "./require-session";
import { SessionOutageNotice } from "./session-outage-notice";

const signedInAs = (userId: string) => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId, fullName: "Lan Nguyen", roles: ["SALE"] } },
});
const refused = (status: number, extra: object = {}) => ({ ok: false, kind: "http", status, fieldErrors: [], ...extra });

/** How often the private page was mounted and unmounted, and what the user typed into it. */
const life = { mounted: 0, unmounted: 0 };

function Page() {
  const [typed, setTyped] = useState("");
  useEffect(() => {
    life.mounted += 1;
    return () => {
      life.unmounted += 1;
    };
  }, []);
  return (
    <label>
      Private page
      <input value={typed} onChange={(event) => setTyped(event.target.value)} />
    </label>
  );
}

const shell = (children: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <RequireSession texts={englishSessionTexts}>{children}</RequireSession>
  </NextIntlClientProvider>
);
const page = () => screen.queryByLabelText("Private page");
const outageText = "We couldn't reach the server to restore your session. You're still signed in.";

/** A page on screen for the signed-in user `u1`. */
async function openPage(children: ReactNode = <Page />) {
  const view = render(shell(children));
  await act(async () => undefined);
  return view;
}

/** Logouts left without an answer; ended after the test, since the next one would join a call still on its way. */
const unanswered: (() => void)[] = [];
const logoutNeverAnswers = () =>
  api.logout.mockReturnValue(new Promise((resolve) => unanswered.push(() => resolve(refused(503)))));
afterEach(async () => {
  await act(async () => unanswered.splice(0).forEach((end) => end()));
});

beforeEach(() => {
  vi.resetAllMocks();
  api.refreshUnlocked.mockResolvedValue(signedInAs("u1"));
  api.logout.mockResolvedValue({ ok: true, status: 204, replayed: false, data: undefined });
  Object.assign(life, { mounted: 0, unmounted: 0 });
  clearLogoutPending(documentJar);
  writeHint(documentJar, "gen-1");
  sessionStore.resetLocal();
});

describe("RequireSession (auth-browser-session §6)", () => {
  it("shows the page once the session is restored, and only the loading text until then", async () => {
    render(shell(<Page />));
    expect(page()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading…");

    await act(async () => undefined);
    expect(page()).not.toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("an outage takes a page away that does not ask to stay, and Try again brings a new one", async () => {
    await openPage();
    act(() => sessionStore.markUnavailable());

    expect(page()).toBeNull();
    expect(life).toEqual({ mounted: 1, unmounted: 1 });
    expect(screen.getByRole("alert").textContent).toBe(outageText);
    expect(screen.getByRole("button", { name: "Sign out on this device" })).toBeTruthy();

    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(page()).not.toBeNull();
    expect(life.mounted).toBe(2);
  });

  it("a 429 says how long to wait", async () => {
    await openPage();
    act(() => sessionStore.markUnavailable(30));
    expect(screen.getByRole("alert").textContent).toContain("Too many requests. Please wait 30 seconds and try again.");
  });

  it("a session that ended takes the page away and says so", async () => {
    await openPage();
    act(() => sessionStore.endLocally("expired"));
    expect(page()).toBeNull();
    expect(screen.getByText("Session expired")).toBeTruthy();
  });

  it("signing out here takes the page away at once, before the server has answered", async () => {
    await openPage();
    act(() => sessionStore.markUnavailable());
    logoutNeverAnswers();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Sign out on this device" })));

    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(page()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    expect(sessionStore.getSnapshot()).toMatchObject({ status: "signed-out", user: null });
  });

  it("a route Next hides holds no private content", async () => {
    const routed = (mode: "visible" | "hidden") => <Activity mode={mode}>{shell(<Page />)}</Activity>;
    const view = render(routed("visible"));
    await act(async () => undefined);
    expect(page()).not.toBeNull();

    view.rerender(routed("hidden"));
    await act(async () => undefined);
    expect(page()).toBeNull();
  });
});

/** An outage as the server makes it: the session cannot be renewed (`markUnavailable()` alone means a refusal). */
async function refreshAnswers(answer: object) {
  api.refreshUnlocked.mockResolvedValue(answer);
  await act(async () => void (await sessionStore.forceRefresh("at")));
}
const passes = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("the full outage screen (survey-checklist AS-18)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("outageBlock_onlineSightAnd10Minutes_sendsNoRefresh", async () => {
    await openPage();
    await refreshAnswers(refused(503));
    expect(page()).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(outageText);

    const before = api.refreshUnlocked.mock.calls.length;
    await act(async () => void window.dispatchEvent(new Event("online")));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await passes(600_000);
    expect(api.refreshUnlocked).toHaveBeenCalledTimes(before);
  });
});

describe("a page that holds work only it has stays through an outage (SV-191)", () => {
  /** As the staff workspace renders it: the role gate inside the session gate. */
  const keptPage = (
    <RequireRole anyOf={["SALE"]}>
      <SessionOutageNotice />
      <Page />
    </RequireRole>
  );
  const type = (value: string) => fireEvent.change(screen.getByLabelText("Private page"), { target: { value } });
  const typed = () => (page() as HTMLInputElement | null)?.value;
  const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });

  it("shows nothing extra while signed in", async () => {
    await openPage(keptPage);
    expect(page()).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Try again")).toBeNull();
  });

  it("keeps the page and what was typed, says what happened, and Try again brings the session back under it", async () => {
    await openPage(keptPage);
    type("Two rooms in a row");
    act(() => sessionStore.markUnavailable());
    expect(typed()).toBe("Two rooms in a row");
    expect(screen.getByRole("alert").textContent).toBe(outageText);
    expect(button("Sign out on this device")).not.toBeNull();

    let answer: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => void fireEvent.click(button("Try again") as HTMLElement));
    expect(sessionStore.getSnapshot().status).toBe("restoring");
    expect(typed()).toBe("Two rooms in a row");
    expect(screen.getByRole("alert").textContent).toBe(outageText);
    expect(button("Loading…")?.disabled).toBe(true);

    await act(async () => answer(signedInAs("u1")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(typed()).toBe("Two rooms in a row");
    expect(life).toEqual({ mounted: 1, unmounted: 0 });
  });

  it("says how long to wait after a 429", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable(30));
    expect(screen.getByRole("alert").textContent).toContain("Please wait 30 seconds and try again.");
    expect(page()).not.toBeNull();
  });

  // Private data leaves the screen as soon as the session is really over, however it ended.
  it("a session the server ended takes the page away", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    api.refreshUnlocked.mockResolvedValue(refused(401));
    await act(async () => void fireEvent.click(button("Try again") as HTMLElement));
    expect(page()).toBeNull();
    expect(screen.getByText("Session expired")).toBeTruthy();
  });

  it("another account behind the refresh cookie takes the page away", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    api.refreshUnlocked.mockResolvedValue(signedInAs("u2"));
    api.logoutUnlocked.mockResolvedValue({ ok: true, status: 204, replayed: false, data: undefined });
    await act(async () => void fireEvent.click(button("Try again") as HTMLElement));
    expect(page()).toBeNull();
    expect(api.logoutUnlocked).toHaveBeenCalledTimes(1);
  });

  it("a sign-out or another sign-in in another tab takes the page away", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    // What the cross-tab sync does with either (`session-sync.ts`).
    act(() => sessionStore.resetLocal());
    expect(page()).toBeNull();
  });

  it("a retry that finds another sign-in in this browser takes the page away", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    writeHint(documentJar, "gen-2");
    await act(async () => void fireEvent.click(button("Try again") as HTMLElement));
    expect(page()).toBeNull();
  });

  it("a role taken away meanwhile shows the 403 screen as soon as the session is back", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    const answer = signedInAs("u1");
    api.refreshUnlocked.mockResolvedValue({ ...answer, data: { ...answer.data, user: { ...answer.data.user, roles: [] } } });
    await act(async () => void fireEvent.click(button("Try again") as HTMLElement));
    expect(page()).toBeNull();
    expect(screen.getByText("You don't have access to this page")).toBeTruthy();
  });

  it("the role gate alone, outside the session gate, shows nothing during an outage", async () => {
    await openPage();
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <RequireRole anyOf={["SALE"]}>Gate alone</RequireRole>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Gate alone")).toBeTruthy();
    act(() => sessionStore.markUnavailable());
    expect(screen.queryByText("Gate alone")).toBeNull();
  });

  it("Sign out on this device takes the page away before the server has answered", async () => {
    await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    logoutNeverAnswers();
    act(() => void fireEvent.click(button("Sign out on this device") as HTMLElement));
    expect(page()).toBeNull();
    expect(api.logout).toHaveBeenCalledTimes(1);
  });

  it("an outage before the page was ever shown shows the block, not the page", async () => {
    api.refreshUnlocked.mockResolvedValue(refused(503));
    await openPage(keptPage);
    expect(page()).toBeNull();
    expect(life.mounted).toBe(0);
    expect(screen.getByRole("alert").textContent).toBe(outageText);
  });

  it("only while the part that asks for it is on screen: the next page gets the block", async () => {
    const view = await openPage(keptPage);
    act(() => sessionStore.markUnavailable());
    expect(page()).not.toBeNull();
    view.rerender(shell(<Page />));
    expect(page()).toBeNull();
    expect(button("Try again")).not.toBeNull();
  });

  it("a page Next hides inside the workspace frame asks for nothing: an outage then shows the block", async () => {
    const framed = (mode: "visible" | "hidden") => shell(<Activity mode={mode}>{keptPage}</Activity>);
    const view = render(framed("visible"));
    await act(async () => undefined);
    view.rerender(framed("hidden"));
    await act(async () => undefined);
    act(() => sessionStore.markUnavailable());
    expect(page()).toBeNull();
    expect(button("Try again")).not.toBeNull();
  });

  it("a hidden route holds no private content during an outage, and shows the block when it comes back", async () => {
    const routed = (mode: "visible" | "hidden") => <Activity mode={mode}>{shell(keptPage)}</Activity>;
    const view = render(routed("visible"));
    await act(async () => undefined);
    act(() => sessionStore.markUnavailable());
    expect(page()).not.toBeNull();
    view.rerender(routed("hidden"));
    await act(async () => undefined);
    expect(page()).toBeNull();
    view.rerender(routed("visible"));
    await act(async () => undefined);
    expect(page()).toBeNull();
    expect(button("Try again")).not.toBeNull();
  });
});

describe("a page that stays tries the session again by itself (survey-checklist AS-17)", () => {
  let sight: DocumentVisibilityState = "visible";
  beforeEach(() => {
    vi.useFakeTimers();
    sight = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => sight);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const event = (target: EventTarget, name: string) => act(async () => void target.dispatchEvent(new Event(name)));
  const online = () => event(window, "online");
  const turned = (to: DocumentVisibilityState) => {
    sight = to;
    return event(document, "visibilitychange");
  };
  const status = () => sessionStore.getSnapshot().status;
  /** The refresh calls since the last look. */
  const tries = () => api.refreshUnlocked.mock.calls.splice(0).length;

  /** The page, and an outage by a refresh that got this answer. */
  async function outage(answer: object = refused(503)) {
    const view = await openPage(
      <>
        <SessionOutageNotice />
        <Page />
      </>,
    );
    await refreshAnswers(answer);
    expect(status()).toBe("unavailable");
    expect(page()).not.toBeNull();
    tries();
    return view;
  }

  it("outageNotice_online_triesAtOnce", async () => {
    await outage();
    api.refreshUnlocked.mockResolvedValue(signedInAs("u1"));
    await online();
    expect(tries()).toBe(1);
    expect(status()).toBe("signed-in");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(life).toEqual({ mounted: 1, unmounted: 0 });
  });

  it("outageNotice_backInSight_triesAtOnce", async () => {
    await outage();
    await turned("hidden");
    expect(tries()).toBe(0);
    await turned("visible");
    expect(tries()).toBe(1);
  });

  it("outageNotice_firstTry_doesNotWaitForTheStoresOwn", async () => {
    await outage();
    await passes(5_000);
    await online();
    expect(tries()).toBe(1);
  });

  it("outageNotice_secondSignalWithin30s_goesAtItsEnd", async () => {
    await outage();
    await online();
    expect(tries()).toBe(1);
    await passes(10_000);
    await online();
    await turned("visible");
    await passes(19_999);
    expect(tries()).toBe(0);
    await passes(1);
    expect(tries()).toBe(1);
    // One signal, one try: the next one is that of the clock.
    await passes(59_999);
    expect(tries()).toBe(0);
    await passes(1);
    expect(tries()).toBe(1);
  });

  it("outageNotice_inSight_every60s", async () => {
    await outage();
    await passes(59_999);
    expect(tries()).toBe(0);
    await passes(1);
    expect(tries()).toBe(1);
    await passes(300_000);
    expect(tries()).toBe(5);
  });

  it("outageNotice_outOfSight_triesNothing", async () => {
    await outage();
    await turned("hidden");
    await online();
    await passes(600_000);
    expect(tries()).toBe(0);
  });

  it("outageNotice_named429_isKept", async () => {
    await outage(refused(429, { retryAfterSeconds: 90 }));
    await online();
    await passes(89_999);
    expect(tries()).toBe(0);
    await passes(1);
    expect(tries()).toBe(1);
  });

  it("outageNotice_updateOfTheUser_doesNotMoveANamedWait", async () => {
    await outage(refused(429, { retryAfterSeconds: 90 }));
    await passes(60_000);
    act(() => sessionStore.updateUser({ phoneVerified: true }));
    await passes(30_000);
    expect(tries()).toBe(1);
  });

  it("outageNotice_refused_onlyTheButtonTries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await outage(refused(403));
    await online();
    await turned("hidden");
    await turned("visible");
    await passes(600_000);
    expect(tries()).toBe(0);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(tries()).toBe(1);
  });

  it("outageNotice_restored_stopsTrying", async () => {
    await outage();
    api.refreshUnlocked.mockResolvedValue(signedInAs("u1"));
    await passes(60_000);
    expect(tries()).toBe(1);
    await online();
    await passes(300_000);
    expect(tries()).toBe(0);

    // The next outage is a new one: its first try waits for nothing.
    await refreshAnswers(refused(503));
    tries();
    await online();
    expect(tries()).toBe(1);
  });

  it("outageNotice_onlineDuringATry_goesAtTheEndOf30s", async () => {
    await outage();
    let answer: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await online();
    expect(status()).toBe("restoring");
    await passes(5_000);
    await online();
    expect(tries()).toBe(1);
    await act(async () => answer(refused(503)));
    await passes(24_999);
    expect(tries()).toBe(0);
    await passes(1);
    expect(tries()).toBe(1);
  });

  it("outageNotice_clockSetBack_stillTries", async () => {
    await outage();
    await online();
    expect(tries()).toBe(1);
    vi.setSystemTime(Date.now() - 3_600_000);
    await passes(60_000);
    expect(tries()).toBe(1);
  });

  it("outageNotice_named429_ofManyWeeks_noTimerSpins", async () => {
    await outage(refused(429, { retryAfterSeconds: 60 * 24 * 3600 }));
    const timers = vi.spyOn(globalThis, "setTimeout");
    await online();
    expect(timers).toHaveBeenCalled();
    expect(timers.mock.calls.every(([, ms]) => (ms ?? 0) <= 2 ** 31 - 1)).toBe(true);
    await passes(1_000);
    expect(tries()).toBe(0);
  });

  it("outageNotice_onlineDuringTheRefreshThatFails_goesAfter30s", async () => {
    await openPage(
      <>
        <SessionOutageNotice />
        <Page />
      </>,
    );
    let answer: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    api.refreshUnlocked.mockResolvedValue(refused(503));
    let refresh: Promise<unknown> = Promise.resolve();
    tries();
    await act(async () => void (refresh = sessionStore.forceRefresh("at")));
    await online();
    expect(status()).toBe("signed-in");
    expect(tries()).toBe(1);
    await passes(1_000);
    await act(async () => {
      answer(refused(503));
      await refresh;
    });
    await passes(29_999);
    expect(tries()).toBe(0);
    await passes(1);
    expect(tries()).toBe(1);
    // An old signal is not one of this outage.
    api.refreshUnlocked.mockResolvedValue(signedInAs("u1"));
    await passes(60_000);
    expect(status()).toBe("signed-in");
    await online();
    await passes(61_000);
    tries();
    await refreshAnswers(refused(503));
    expect(tries()).toBe(1);
    await passes(59_999);
    expect(tries()).toBe(0);
  });

  it("outageNotice_signalDuringALongTry_aCallThatJoinedItIsUnavailable", async () => {
    await outage();
    let answer: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    // The next try has no answer yet when the call reads the session.
    let answerNext: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValueOnce(new Promise((resolve) => (answerNext = resolve)));
    await online();
    const joined = callApi(() => Promise.reject(new Error("not sent")));
    await passes(31_000);
    await online();
    expect(tries()).toBe(1);
    await act(async () => answer(refused(503)));
    // Its caller must see the outage: "signed-out" would stop what waits for the session, such as photos on their way.
    expect(await joined).toMatchObject({ ok: false, kind: "unavailable" });
    await passes(1);
    expect(tries()).toBe(1);
    await act(async () => answerNext(refused(503)));
  });

  it("outageNotice_anotherPageOpened_theTimesGoOn", async () => {
    const { rerender } = await outage();
    await online();
    expect(tries()).toBe(1);
    await passes(10_000);
    // Another page of the workspace: its notice is a new one.
    rerender(
      shell(
        <>
          <SessionOutageNotice key="another" />
          <Page key="another page" />
        </>,
      ),
    );
    await online();
    expect(tries()).toBe(0);
    await passes(20_000);
    expect(tries()).toBe(1);
  });

  it("outageNotice_automaticTry_leavesTheFocusOnTheButton", async () => {
    await outage();
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Try again" });
    button.focus();
    let answer: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await online();
    expect(status()).toBe("restoring");
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("Try again");
    // A press joins the try under way, and shows it.
    await act(async () => void fireEvent.click(button));
    expect(tries()).toBe(1);
    expect(button.disabled).toBe(true);
    await act(async () => answer(refused(503)));
    expect(button.disabled).toBe(false);
  });

  it("outageNotice_named429_theWaitStaysDuringAnAutomaticTry (SV-479)", async () => {
    await outage(refused(429, { retryAfterSeconds: 60 }));
    const wait = () => screen.queryByText(/Please wait 60 seconds and try again\./);
    const said = wait();
    expect(said).not.toBeNull();
    let answer: (value: unknown) => void = () => undefined;
    api.refreshUnlocked.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await passes(60_000);
    expect(status()).toBe("restoring");
    expect(wait()).toBe(said);
    await act(async () => answer(refused(429, { retryAfterSeconds: 60 })));
    expect(status()).toBe("unavailable");
    // The same line: a screen reader has nothing new to read.
    expect(wait()).toBe(said);

    // A try that fails without a named time takes it away.
    await refreshAnswers(refused(503));
    await passes(60_000);
    expect(status()).toBe("unavailable");
    expect(wait()).toBeNull();
  });

  it("outageNotice_named429_isNotSaidInTheNextOutage (SV-479)", async () => {
    await outage(refused(429, { retryAfterSeconds: 60 }));
    api.refreshUnlocked.mockResolvedValue(signedInAs("u1"));
    await passes(60_000);
    expect(status()).toBe("signed-in");
    await refreshAnswers(refused(503));
    expect(status()).toBe("unavailable");
    api.refreshUnlocked.mockReturnValueOnce(new Promise(() => undefined));
    await online();
    await passes(30_000);
    expect(status()).toBe("restoring");
    expect(screen.queryByText(/Please wait/)).toBeNull();
  });

  it("outageNotice_named429_aPressTakesTheWaitAway (SV-479)", async () => {
    await outage(refused(429, { retryAfterSeconds: 60 }));
    api.refreshUnlocked.mockReturnValueOnce(new Promise(() => undefined));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(status()).toBe("restoring");
    expect(screen.queryByText(/Please wait/)).toBeNull();
  });

  it("outageNotice_button_stillWorks", async () => {
    await outage();
    api.refreshUnlocked.mockResolvedValue(signedInAs("u1"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(tries()).toBe(1);
    expect(status()).toBe("signed-in");
  });

  it("outageNotice_pageGone_triesNothing", async () => {
    await outage();
    cleanup();
    await online();
    await passes(300_000);
    expect(tries()).toBe(0);
  });
});
