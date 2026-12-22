import { act, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { callApi, englishSessionTexts, RequireSession, SessionOutageNotice } from "@/features/auth/client";
import { SessionProvider } from "@/features/auth/public";
import en from "@/i18n/messages/en.json";

// Only the network and the router are fakes: the session, its sync with other tabs and the list are the real ones.
vi.mock("next/navigation", () => {
  const router = { replace: () => undefined, refresh: () => undefined };
  const query = "scope=all&status=ASSIGNED";
  return { usePathname: () => "/workspace/owner-leads", useSearchParams: () => new URLSearchParams(query), useRouter: () => router };
});

import { LeadListView } from "./lead-list-view";

configure({ asyncUtilTimeout: 5_000 });

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
/** The API: who a refresh signs in, the lead it lists, whether it is down and whether it still takes its last token. */
const api = { user: "u-first", code: "SV-E2EA-L007", down: false, tokenValid: true };

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (api.down && pathname.endsWith("/refresh")) return new Response(null, { status: 503 });
  if (pathname.endsWith("/logout")) return new Response(null, { status: 204 });
  if (!api.tokenValid) return new Response(null, { status: 401 });
  if (pathname.endsWith("/auth/session/refresh")) {
    return json({ accessToken: api.user, expiresIn: 900, tokenType: "Bearer", user: { userId: api.user, fullName: api.user, roles: ["SALE_LEADER"] } });
  }
  if (pathname.endsWith("/owner-lead-assignees")) return json([{ userId: "u-lan", fullName: "Lan Nguyen", roles: ["SALE"] }]);
  if (pathname.includes("wards")) return json([]);
  const lead = { id: api.code, requestCode: api.code, status: "ASSIGNED", version: 1, assignedUserId: "u-sale" };
  return json({ items: [lead], page: 0, size: 20, totalElements: 1 });
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
  vi.stubGlobal("fetch", (request: Request) => answer(request));
});

// The session of the tab outlives a test: signed out from another tab, while this page still listens.
afterEach(async () => {
  document.cookie = "sv_signed_in=; path=/; max-age=0";
  await act(async () => void window.dispatchEvent(new Event("focus")));
});

/** The list as the staff workspace shows it, with the notice that keeps a page during an outage of the session. */
async function openAssignDialog(signIn: string, meanwhile: Partial<typeof api> = {}) {
  Object.assign(api, { down: false, tokenValid: true, user: "u-first", code: "SV-E2EA-L007" });
  document.cookie = `sv_signed_in=${signIn}; path=/`;
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <SessionProvider>
        <RequireSession texts={englishSessionTexts}>
          <SessionOutageNotice />
          <LeadListView />
        </RequireSession>
      </SessionProvider>
    </NextIntlClientProvider>,
  );
  fireEvent.click((await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L007" }))[0]);
  Object.assign(api, meanwhile);
  fireEvent.click(screen.getByRole("button", { name: "Assign selected" }));
  await screen.findByRole("dialog", { name: /^Assign 1 lead/ });
}

const firstUserShown = () => screen.queryByRole("dialog") ?? screen.queryAllByText(/SV-E2EA-L007|1 lead selected/)[0] ?? null;

/** Someone else signs in from another tab, and this tab restores that sign-in without the reload of a real browser. */
async function secondUserArrives(signIn: string) {
  Object.assign(api, { down: false, tokenValid: true, user: "u-second", code: "SV-E2EA-L900" });
  document.cookie = `sv_signed_in=${signIn}; path=/`;
  await act(async () => void window.dispatchEvent(new Event("focus")));
  expect(firstUserShown()).toBeNull();
  await act(async () => void (await callApi((client) => client.GET("/api/v1/staff/owner-lead-assignees"))));
  await screen.findAllByRole("checkbox", { name: "Select SV-E2EA-L900" });
  expect(firstUserShown()).toBeNull();
}

// SV-297 (b): the leads given to an open dialog are not tied to the user, because no other user ever meets them: the
// session gate takes the page out first. The browser also reloads or leaves the page; jsdom does not, so each test
// shows the worst case.
describe("LeadListView, another account in the same tab (SV-297)", () => {
  it("assignDialogOpen_anotherTabSignsInAsSomeoneElse_nothingOfTheFirstUserStays", async () => {
    await openAssignDialog("first");
    await secondUserArrives("second");
  });

  it("assignDialogOpen_outageEndsWithAnotherAccount_nothingOfTheFirstUserStays", async () => {
    // The people of the dialog are asked for while the session cannot be reached.
    await openAssignDialog("third", { down: true, tokenValid: false });
    await screen.findByText(/You're still signed in/);
    // The page stays meanwhile, the dialog too.
    expect(screen.queryByRole("dialog")).not.toBeNull();
    // The first "Try again" is the notice's; the dialog has one for its people. A real browser blocks the page behind
    // an open dialog, which jsdom does not: once more the worst case.
    const retry = screen.getAllByRole("button", { name: "Try again" })[0];
    Object.assign(api, { down: false, tokenValid: true, user: "u-second", code: "SV-E2EA-L900" });
    await act(async () => void fireEvent.click(retry));
    await waitFor(() => expect(firstUserShown()).toBeNull());
    await secondUserArrives("fourth");
  });
});
