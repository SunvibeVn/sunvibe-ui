import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import { contextOf } from "../../lib/checklist/correction-rule";
import { A } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import type { UploadInput } from "../../services/media-upload-transport";
import { SurveyCallsProvider } from "../survey/survey-calls-context";

import { ChecklistProvider } from "./checklist-context";
import { PHOTO_VIEW, pageController, photoItem, photoList } from "./media-fixtures.test-support";
import { ChecklistMediaScope } from "./media-scope";

const uploads = vi.hoisted(() => [] as UploadInput[]);
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));
vi.mock("../../services/media-api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listMedia: () => Promise.resolve({ ok: true, status: 200, replayed: false, data: photoList() }),
  createMedia: () => Promise.resolve({ ok: true, status: 201, replayed: false, data: { media: photoItem("M1", "AWAITING_CONTENT"), setVersion: 3 } }),
}));
vi.mock("../../services/media-upload-transport", () => ({
  uploadMediaContent: (input: UploadInput) => {
    uploads.push(input);
    return new Promise(() => undefined);
  },
}));
vi.mock("../../lib/content-hash", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sha256OfBlob: () => Promise.resolve({ hex: "a".repeat(64), base64: "qq==" }),
}));

// G8 shows nothing of the photos: it renders again only when the whole form does.
const renders = vi.hoisted(() => ({ terms: 0 }));
vi.mock("./terms-panel", async (importOriginal) => {
  const { TermsPanel } = await importOriginal<typeof import("./terms-panel")>();
  return {
    TermsPanel: () => {
      renders.terms += 1;
      return createElement(TermsPanel);
    },
  };
});

import { ChecklistEdit } from "./checklist-edit";

const calls = { getLeadSurvey: () => new Promise<never>(() => undefined), listWards: () => new Promise<never>(() => undefined) };

beforeEach(() => {
  uploads.length = 0;
  renders.terms = 0;
});

describe("ChecklistEdit while a photo is on its way (SV-258)", { timeout: 40_000 }, () => {
  it("a progress event moves the photo's row and renders no other panel", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <SurveyCallsProvider value={calls}>
          <ChecklistProvider value={pageController({ ctx: contextOf(PHOTO_VIEW), locks: NO_LOCKS })}>
            <ChecklistMediaScope>
              <ChecklistEdit />
            </ChecklistMediaScope>
          </ChecklistProvider>
        </SurveyCallsProvider>
      </NextIntlClientProvider>,
    );
    fireEvent.change(await screen.findByLabelText(/^Evidence category/), { target: { value: "DETAIL" } });
    fireEvent.change(screen.getByLabelText("Take photo"), { target: { files: [new File(["x"], "camera.jpg", { type: "image/jpeg" })] } });
    const bar = await screen.findByRole("progressbar");
    expect(uploads).toHaveLength(1);

    const before = renders.terms;
    expect(before).toBeGreaterThan(0);
    for (const sent of [25, 50, 75]) {
      act(() => uploads[0].onProgress?.(sent, 100));
      expect(bar.getAttribute("aria-valuenow")).toBe(String(sent));
    }
    expect(renders.terms).toBe(before);
  });
});
