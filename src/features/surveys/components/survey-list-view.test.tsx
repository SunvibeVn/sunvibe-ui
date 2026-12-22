import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { SurveyPage } from "../types";

// Edges only: the URL (a SALE on "My Surveys", already normalized), the signed-in user, and the list call.
const { router, session, url } = vi.hoisted(() => {
  const user = {
    userId: "u-sale",
    fullName: "Lan Nguyen",
    username: null,
    roles: ["SALE"],
    phoneVerified: true,
    emailVerified: true,
    requiredAction: null,
  };
  return { router: { replace: () => undefined }, session: { status: "signed-in", user }, url: { query: "scope=mine" } };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspace/surveys",
  useSearchParams: () => new URLSearchParams(url.query),
  useRouter: () => router,
}));

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => session as SessionSnapshot,
}));

vi.mock("../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/surveys-api")>()),
  listSurveys: vi.fn(),
}));
vi.mock("../services/checklists-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/checklists-api")>()),
  getReviewQueue: vi.fn(),
}));

import { getReviewQueue } from "../services/checklists-api";
import { listSurveys } from "../services/surveys-api";

import { SurveyListView } from "./survey-list-view";

const EMPTY: ApiResult<SurveyPage> = { ok: true, status: 200, replayed: false, data: { items: [], page: 0, size: 20, totalElements: 0 } };

const failed = (status: number): ApiResult<SurveyPage> => ({
  ok: false,
  kind: "http",
  status,
  fieldErrors: [],
  correlationId: "c0ffee12",
});

/** The workspace layout's provider: English messages (C-41). */
const list = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <SurveyListView />
  </NextIntlClientProvider>
);
const renderList = () => render(list());

describe("SurveyListView", () => {
  beforeEach(() => {
    vi.mocked(listSurveys).mockReset();
    vi.mocked(getReviewQueue).mockReset();
    session.status = "signed-in";
    url.query = "scope=mine";
  });

  it("shows a loading state while the list is on its way", async () => {
    vi.mocked(listSurveys).mockReturnValue(new Promise(() => undefined));

    renderList();

    expect((await screen.findByRole("status")).textContent).toContain("Loading surveys…");
    expect(screen.getByRole("link", { name: "My Surveys" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says there is nothing scheduled when the list is empty", async () => {
    vi.mocked(listSurveys).mockResolvedValue(EMPTY);

    renderList();

    expect(await screen.findByText("You have no scheduled surveys.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the error with its support code, and Try again reads the list again", async () => {
    vi.mocked(listSurveys).mockResolvedValueOnce(failed(500)).mockResolvedValueOnce(EMPTY);

    renderList();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not load the surveys.");
    expect(alert.textContent).toContain("Support code: c0ffee12");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("You have no scheduled surveys.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tells a viewer the server refuses that they may not see these surveys", async () => {
    vi.mocked(listSurveys).mockResolvedValue(failed(403));

    renderList();

    expect((await screen.findByRole("alert")).textContent).toContain("You are not allowed to see these surveys.");
  });

  describe("when its tab is shown again (SV-200)", () => {
    const comeBack = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));

    it("reads once, without the loading state, and keeps what is shown when no answer comes", async () => {
      vi.mocked(listSurveys).mockResolvedValue(EMPTY);
      renderList();
      await screen.findByText("You have no scheduled surveys.");

      vi.mocked(listSurveys).mockResolvedValue({ ok: false, kind: "network" });
      await comeBack();
      expect(listSurveys).toHaveBeenCalledTimes(2);
      expect(screen.getByText("You have no scheduled surveys.")).toBeTruthy();
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("reads nothing while the session cannot be restored (S-17), then catches up from the loading state", async () => {
      vi.mocked(listSurveys).mockResolvedValue({ ok: false, kind: "unavailable" });
      session.status = "unavailable";
      const { rerender } = renderList();
      await act(async () => undefined);
      expect(listSurveys).toHaveBeenCalledTimes(1);
      await comeBack();
      expect(listSurveys).toHaveBeenCalledTimes(1);

      let land: (answer: ApiResult<SurveyPage>) => void = () => undefined;
      vi.mocked(listSurveys).mockReturnValue(new Promise((resolve) => (land = resolve)));
      session.status = "signed-in";
      await act(async () => rerender(list()));
      expect(listSurveys).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("status").textContent).toContain("Loading surveys…");
      await act(async () => land(EMPTY));
      expect(screen.getByText("You have no scheduled surveys.")).toBeTruthy();
    });

    it("never reads the review queue again: it is not polled (survey-checklist submission handoff 6)", async () => {
      url.query = "scope=mine&tab=reviews";
      vi.mocked(getReviewQueue).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [], page: 0, size: 20, totalElements: 0 } });
      renderList();
      await screen.findByText(en.Surveys.reviews.empty);
      await comeBack();
      expect(getReviewQueue).toHaveBeenCalledTimes(1);
      expect(listSurveys).not.toHaveBeenCalled();
    });

    it("a refusal replaces what is shown", async () => {
      vi.mocked(listSurveys).mockResolvedValue(EMPTY);
      renderList();
      await screen.findByText("You have no scheduled surveys.");

      vi.mocked(listSurveys).mockResolvedValue(failed(403));
      await comeBack();
      expect(screen.queryByText("You have no scheduled surveys.")).toBeNull();
      expect(screen.getByRole("alert").textContent).toContain("You are not allowed to see these surveys.");
    });
  });
});
