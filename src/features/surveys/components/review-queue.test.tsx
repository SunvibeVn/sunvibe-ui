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
  it("is read again once the session is back after an outage, and not when the tab is shown again (SV-200)", async () => {
    vi.mocked(getReviewQueue).mockResolvedValueOnce({ ok: false, kind: "unavailable" });
    session.status = "unavailable";
    const { rerender } = render(queue());
    await act(async () => undefined);
    expect(screen.queryByText(en.Surveys.reviews.empty)).toBeNull();

    vi.mocked(getReviewQueue).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { items: [], page: 0, size: 20, totalElements: 0 } });
    session.status = "signed-in";
    rerender(queue());
    expect(await screen.findByText(en.Surveys.reviews.empty)).toBeTruthy();
    expect(getReviewQueue).toHaveBeenCalledTimes(2);

    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(getReviewQueue).toHaveBeenCalledTimes(2);
  });
});
