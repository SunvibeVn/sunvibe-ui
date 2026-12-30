import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, type ReactNode, useCallback, useRef, useState } from "react";
import { type Mock, vi } from "vitest";

import { type ApiResult, englishSessionTexts, RequireSession } from "@/features/auth/client";
import { SessionProvider } from "@/features/auth/public";
import en from "@/i18n/messages/en.json";
import { usePageHide } from "@/lib/use-page-hide";

import type { IntakeViewer } from "../lib/intake-viewer";
import type { IntakeBlock } from "../types";

import { type IntakeController, IntakeProvider } from "./intake-context";

export const ASSIGNEE: IntakeViewer = { assignee: true, manager: false };
export const MANAGER: IntakeViewer = { assignee: false, manager: true };

export const answered = <T,>(data: T): ApiResult<T> => ({ ok: true, data, status: 200, replayed: false });

export const refused = (status: number, code: string, ...fields: string[]): ApiResult<never> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "server text" })),
  correlationId: "c-1",
});

/** Messages, time zone and language as the workspace layout gives them. */
export const inWorkspace = (children: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    {children}
  </NextIntlClientProvider>
);

export type PageCalls = {
  reload: Mock<IntakeController["reload"]>;
  apply: Mock<IntakeController["apply"]>;
  leave: Mock<IntakeController["leave"]>;
  notify: Mock<IntakeController["notify"]>;
};

/** jsdom has no layout, so it has no scrolling either. */
const withoutLayout = (): void => {
  Element.prototype.scrollIntoView = () => undefined;
};

type PageState = { block: IntakeBlock; viewer?: IntakeViewer; epoch?: number };

/** The page around one step or panel, with the command lock of the real page. */
function PageAround({ state, calls, children }: { state: PageState; calls: PageCalls; children: ReactNode }) {
  const [sources, setSources] = useState<readonly string[]>([]);
  const setBusy = useCallback((source: string, busy: boolean) => {
    setSources((prev) => [...prev.filter((item) => item !== source), ...(busy ? [source] : [])]);
  }, []);
  const visits = useRef(0);
  const visit = useCallback(() => visits.current, []);
  usePageHide(useCallback(() => void (visits.current += 1), []));
  const controller: IntakeController = {
    leadId: "L1",
    wardCode: null,
    block: state.block,
    viewer: state.viewer ?? ASSIGNEE,
    epoch: state.epoch ?? 0,
    busy: sources.length > 0,
    setBusy,
    visit,
    ...calls,
  };
  return <IntakeProvider value={controller}>{children}</IntakeProvider>;
}

/** Draws `step` for a block; `read` draws it again as after a newer read, `calls` are what it asked of the page. */
export function renderStep(step: ReactNode, first: PageState) {
  withoutLayout();
  const calls: PageCalls = { reload: vi.fn(async () => undefined), apply: vi.fn(), leave: vi.fn(), notify: vi.fn() };
  const at = (state: PageState) =>
    inWorkspace(
      <PageAround state={state} calls={calls}>
        {step}
      </PageAround>,
    );
  const { container, rerender, unmount } = render(at(first));
  return { calls, container, unmount, read: (state: PageState) => rerender(at(state)) };
}

/** Every address asked for and every body sent, over a `fetch` that answers as the API does. */
export type FakeApi = {
  block: IntakeBlock;
  roles: string[];
  /** The user this page belongs to; the lead's assignee is `U-sale`. */
  userId: string;
  sent: { method: string; path: string; search: string; body: unknown }[];
  /** Answers beside the session, the block and the lead, by `METHOD path-end`. */
  answers: Record<string, () => Response | Promise<Response>>;
};

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const fakeApi = (block: IntakeBlock, change: Partial<FakeApi> = {}): FakeApi => ({
  block,
  roles: ["SALE"],
  userId: "U-sale",
  sent: [],
  answers: {},
  ...change,
});

let signIns = 0;

/** Signs the user in and answers the page's calls, until `signOut`. */
export function serve(api: FakeApi): void {
  signIns += 1;
  document.cookie = `sv_signed_in=gen-${signIns}; path=/`;
  withoutLayout();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const { pathname, search } = new URL(request.url);
      if (pathname.endsWith("/auth/session/refresh")) {
        const user = { userId: api.userId, fullName: "Test User", roles: api.roles };
        return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user });
      }
      const body: unknown = request.method === "GET" ? null : await request.json();
      api.sent.push({ method: request.method, path: pathname, search, body });
      const own = Object.entries(api.answers).find(([key]) => `${request.method} ${pathname}`.startsWith(`${key.split(" ")[0]} `) && pathname.endsWith(key.split(" ")[1]));
      if (own !== undefined) return own[1]();
      if (request.method === "GET" && pathname.endsWith("/inventory-intake")) return json(200, api.block);
      if (request.method === "GET" && /\/owner-leads\/[^/]+$/.test(pathname)) {
        return json(200, { id: "L1", version: 1, assignedUserId: "U-sale", requestCode: "SV-E2EA-AA2N" });
      }
      return json(404, { code: "NOT_FOUND" });
    }),
  );
}

export const renderSignedIn = (children: ReactNode) =>
  render(
    inWorkspace(
      <SessionProvider>
        <RequireSession texts={englishSessionTexts}>{children}</RequireSession>
      </SessionProvider>,
    ),
  );

/** The session of the tab outlives a test: signed out from another tab, while the page still listens. */
export async function signOut(): Promise<void> {
  document.cookie = "sv_signed_in=; path=/; max-age=0";
  await act(async () => void window.dispatchEvent(new Event("focus")));
  vi.unstubAllGlobals();
}

export const type = (field: HTMLElement, value: string): void => void fireEvent.change(field, { target: { value } });

/** Presses a button that is on and lets what it started settle. */
export async function press(name: string | RegExp): Promise<void> {
  const button = screen.getByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => {
    if (button.disabled) throw new Error(`"${name}" is off`);
  });
  await act(async () => void fireEvent.click(button));
}

/** The person leaves for another site; the browser may keep the page for Back. */
export const hidePage = (): void => void act(() => void window.dispatchEvent(new Event("pagehide")));

/** The browser shows the page again that it kept for Back. */
export const showPage = (): void => void act(() => void window.dispatchEvent(new Event("pageshow")));

/** The browser shows the page as it kept it, whole, for Back; the first showing of a page is not `persisted`. */
export const restorePage = (persisted = true): Promise<void> =>
  act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted })));

/** A route that Next keeps hidden after navigating inside the app; `leaveOrReturn` hides it and shows it again. */
export function KeptRoute({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  return (
    <>
      <button onClick={() => setHidden((before) => !before)}>Leave or return</button>
      <Activity mode={hidden ? "hidden" : "visible"}>{children}</Activity>
    </>
  );
}
export const leaveOrReturn = (): Promise<void> => press("Leave or return");

/** The titles of the steps and panels, from top to bottom. */
export const titles = (): (string | null)[] => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
