import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, type ReactNode, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { RequireSession } from "./require-session";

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
    api.logout.mockReturnValue(new Promise(() => undefined));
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
