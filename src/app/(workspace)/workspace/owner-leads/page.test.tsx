import { act, configure, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireSession, useSession } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// Only the network and the router are fakes: the session, the API client and the list are the real ones.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/workspace/owner-leads",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("scope=mine"),
}));

import OwnerLeadsPage from "./page";

configure({ asyncUtilTimeout: 10_000 });

const server = { session: "ok" as "ok" | "down" | "ended", tokenValid: true, codes: ["SV-AAAA-0001"], listReads: 0 };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.endsWith("/auth/session/refresh")) {
    if (server.session === "down") return json(503, {});
    if (server.session === "ended") return json(401, {});
    server.tokenValid = true;
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: "U1", fullName: "Anh Sale", roles: ["SALE"] } });
  }
  if (!server.tokenValid) return json(401, {});
  server.listReads += 1;
  const items = server.codes.map((requestCode) => ({
    id: requestCode,
    requestCode,
    status: "ASSIGNED",
    version: 1,
    assignedUserId: "U1",
    lastActivityAt: "2026-11-01T02:00:00Z",
    createdAt: "2026-11-01T02:00:00Z",
  }));
  return json(200, { items, page: 0, size: 20, totalElements: items.length });
}

const SessionStatus = () => <output data-testid="session">{useSession().status}</output>;
const comeBack = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));
const outage = "We couldn't reach the server to restore your session. You're still signed in.";

beforeEach(() => {
  Object.assign(server, { session: "ok", tokenValid: true, codes: ["SV-AAAA-0001"], listReads: 0 });
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("The lead list when its tab is shown again after the token ran out (SV-200)", { timeout: 40_000 }, () => {
  it("without a connection the list and the typed code stay, with the outage notice; Try again brings the new lead", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <SessionStatus />
          <OwnerLeadsPage />
        </RequireSession>
      </NextIntlClientProvider>,
    );
    await screen.findAllByRole("link", { name: "View SV-AAAA-0001" });
    const code = screen.getByRole<HTMLInputElement>("textbox", { name: "Request code" });
    fireEvent.change(code, { target: { value: "SV-AB2" } });

    Object.assign(server, { session: "down", tokenValid: false, codes: ["SV-AAAA-0002", "SV-AAAA-0001"] });
    await comeBack();
    const notice = await screen.findByText(outage);
    expect(notice.closest("[data-notice-strip]")).not.toBeNull();
    expect(screen.getAllByRole("link", { name: "View SV-AAAA-0001" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("textbox", { name: "Request code" })).toBe(code);
    const refreshes = () => vi.mocked(fetch).mock.calls.filter(([request]) => (request as Request).url.endsWith("/auth/session/refresh")).length;
    // Coming into sight tries the session once, and not again within 30 s (survey-checklist AS-D8).
    const before = refreshes();
    await comeBack();
    await vi.waitFor(() => expect(refreshes()).toBe(before + 1));
    // That try ends before the next step: a press during it would join it, and get its answer (SV-479).
    await vi.waitFor(() => expect(screen.getByTestId("session").textContent).toBe("unavailable"));
    await comeBack();
    expect(refreshes()).toBe(before + 1);

    server.session = "ok";
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await screen.findAllByRole("link", { name: "View SV-AAAA-0002" });
    expect(screen.queryByText(outage)).toBeNull();
    expect(code.value).toBe("SV-AB2");
  });

  it("when the session has ended, no lead stays on screen", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <OwnerLeadsPage />
        </RequireSession>
      </NextIntlClientProvider>,
    );
    await screen.findAllByRole("link", { name: "View SV-AAAA-0001" });
    Object.assign(server, { session: "ended", tokenValid: false });
    await comeBack();
    await vi.waitFor(() => expect(screen.queryAllByRole("link", { name: "View SV-AAAA-0001" })).toEqual([]));
  });
});
