import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult, SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { Surveyor } from "../types";

const session = vi.hoisted(() => ({ status: "signed-in", user: { userId: "u-leader" } }));
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: () => ({ ...session }) as SessionSnapshot,
}));
vi.mock("../services/surveys-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/surveys-api")>()),
  listSurveyors: vi.fn(),
}));

import { listSurveyors } from "../services/surveys-api";

import { SurveyFilters } from "./survey-filters";

const filters = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <SurveyFilters state={{ scope: "all", page: 1 }} onSurveyor={() => undefined} />
  </NextIntlClientProvider>
);
const STAFF = { ok: true, status: 200, replayed: false, data: [{ userId: "u-sale", fullName: "Lan Nguyen" }] } as ApiResult<Surveyor[]>;

beforeEach(() => {
  session.status = "signed-in";
  vi.mocked(listSurveyors).mockReset();
});

describe("SurveyFilters after an outage of the session (SV-200)", () => {
  it("reads the surveyors it could not read", async () => {
    vi.mocked(listSurveyors).mockResolvedValue({ ok: false, kind: "unavailable" });
    session.status = "unavailable";
    const { rerender } = render(filters());
    await screen.findByText(en.Surveys.filters.loadFailed);

    vi.mocked(listSurveyors).mockResolvedValue(STAFF);
    session.status = "signed-in";
    rerender(filters());
    expect(await screen.findByRole("option", { name: "Lan Nguyen" })).toBeTruthy();
    expect(screen.queryByText(en.Surveys.filters.loadFailed)).toBeNull();
  });

  it("keeps the surveyors when that read gets no answer, and not when it is refused", async () => {
    vi.mocked(listSurveyors).mockResolvedValue(STAFF);
    const { rerender } = render(filters());
    await screen.findByRole("option", { name: "Lan Nguyen" });
    const outage = async () => {
      session.status = "unavailable";
      rerender(filters());
      session.status = "signed-in";
      await act(async () => rerender(filters()));
    };

    vi.mocked(listSurveyors).mockResolvedValue({ ok: false, kind: "network" });
    await outage();
    expect(listSurveyors).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("option", { name: "Lan Nguyen" })).toBeTruthy();

    vi.mocked(listSurveyors).mockResolvedValue({ ok: false, kind: "http", status: 403, fieldErrors: [] });
    await outage();
    expect(screen.queryByRole("option", { name: "Lan Nguyen" })).toBeNull();
  });
});
