import { act, fireEvent, render, screen } from "@testing-library/react";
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
      <SessionOutageNotice className="sticky" />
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
