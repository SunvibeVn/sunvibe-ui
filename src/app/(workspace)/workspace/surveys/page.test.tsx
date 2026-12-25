import { act, configure, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireSession } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// Only the network and the router are fakes, as in the test of the lead list page.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/workspace/surveys",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("scope=mine"),
}));

import SurveysPage from "./page";

configure({ asyncUtilTimeout: 10_000 });

const server = { session: "ok" as "ok" | "down", tokenValid: true, listReads: 0 };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function answer(request: Request): Promise<Response> {
  if (new URL(request.url).pathname.endsWith("/auth/session/refresh")) {
    if (server.session === "down") return json(503, {});
    server.tokenValid = true;
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: "U1", fullName: "Anh Sale", roles: ["SALE"] } });
  }
  if (!server.tokenValid) return json(401, {});
  server.listReads += 1;
  return json(200, { items: [], page: 0, size: 20, totalElements: 0 });
}

const outage = "We couldn't reach the server to restore your session. You're still signed in.";

beforeEach(() => {
  Object.assign(server, { session: "ok", tokenValid: true, listReads: 0 });
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("The survey list when its tab is shown again after the token ran out (SV-200)", { timeout: 40_000 }, () => {
  it("without a connection the list stays, with the outage notice; Try again reads it", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RequireSession texts={englishSessionTexts}>
          <SurveysPage />
        </RequireSession>
      </NextIntlClientProvider>,
    );
    await screen.findByText("You have no scheduled surveys.");
    const reads = server.listReads;

    Object.assign(server, { session: "down", tokenValid: false });
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    const notice = await screen.findByText(outage);
    expect(notice.closest("[data-notice-strip]")).not.toBeNull();
    expect(screen.getByText("You have no scheduled surveys.")).toBeTruthy();

    server.session = "ok";
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await vi.waitFor(() => expect(server.listReads).toBe(reads + 1));
    expect(screen.queryByText(outage)).toBeNull();
  });
});
