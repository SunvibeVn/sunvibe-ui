import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

const session = vi.hoisted(() => ({ status: "signed-in", user: { userId: "u-leader" } }));
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: () => ({ ...session }) as SessionSnapshot,
}));
vi.mock("../services/checklists-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/checklists-api")>()),
  getReviewQueue: vi.fn(),
}));

import type { SurveyListState } from "../lib/survey-list-url-state";
import { getReviewQueue } from "../services/checklists-api";

import { ReviewQueue } from "./review-queue";

const STATE: SurveyListState = { scope: "mine", tab: "reviews", page: 1 };
const queue = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <ReviewQueue state={STATE} />
  </NextIntlClientProvider>
);

beforeEach(() => {
  session.status = "signed-in";
  vi.mocked(getReviewQueue).mockReset();
});

describe("ReviewQueue", () => {
  it("keeps the queue when the read after an outage gets no answer, and not when it is refused (SV-200)", async () => {
    vi.mocked(getReviewQueue).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [], page: 0, size: 20, totalElements: 0 } });
    const { rerender } = render(queue());
    await screen.findByText(en.Surveys.reviews.empty);
    const outage = async () => {
      session.status = "unavailable";
      rerender(queue());
      session.status = "signed-in";
      await act(async () => rerender(queue()));
    };

    vi.mocked(getReviewQueue).mockResolvedValue({ ok: false, kind: "network" });
    await outage();
    expect(getReviewQueue).toHaveBeenCalledTimes(2);
    expect(screen.getByText(en.Surveys.reviews.empty)).toBeTruthy();

    vi.mocked(getReviewQueue).mockResolvedValue({ ok: false, kind: "http", status: 403, fieldErrors: [] });
    await outage();
    expect(screen.queryByText(en.Surveys.reviews.empty)).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("is read again once the session is back after an outage (SV-200)", async () => {
    vi.mocked(getReviewQueue).mockResolvedValueOnce({ ok: false, kind: "unavailable" });
    session.status = "unavailable";
    const { rerender } = render(queue());
    await act(async () => undefined);
    expect(screen.queryByText(en.Surveys.reviews.empty)).toBeNull();

    vi.mocked(getReviewQueue).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [], page: 0, size: 20, totalElements: 0 } });
    session.status = "signed-in";
    rerender(queue());
    // Nothing was on screen: the loading state shows while the queue catches up.
    expect(screen.getByRole("status")).toBeTruthy();
    expect(await screen.findByText(en.Surveys.reviews.empty)).toBeTruthy();
    expect(getReviewQueue).toHaveBeenCalledTimes(2);
  });
});
