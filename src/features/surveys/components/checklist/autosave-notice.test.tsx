import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import { NO_LOCKS } from "../../lib/checklist/page-state";
import type { ChecklistGroupPath } from "../../types";
import { SurveyCallsProvider } from "../survey/survey-calls-context";
import { type Autosave, type ChecklistController, NO_AUTOSAVE } from "./checklist-context";
import { inChecklist, pageController, PHOTO_VIEW } from "./media-fixtures.test-support";

const shown = vi.hoisted(() => ({ tab: "edit", offline: [] as string[] }));
const autosave = (): Autosave => ({ ...NO_AUTOSAVE, offline: shown.offline as ChecklistGroupPath[] });
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: () => undefined }),
  useSearchParams: () => new URLSearchParams(`tab=${shown.tab}`),
}));
// Its own place is inside the session gate of the layout, which is not part of this test.
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  SessionOutageNotice: () => null,
}));
vi.mock("./use-autosave", () => ({ useAutosave: () => autosave() }));
vi.mock("./use-checklist", () => ({
  useChecklist: () => ({ ...(pageController({ locks: NO_LOCKS }) as ChecklistController), load: { state: "ready", view: PHOTO_VIEW }, commands: {} }),
}));

import { AutosaveNotice } from "./autosave-notice";
import { ChecklistPage } from "./checklist-page";

const LINE = "Not saved: G1 Identification, G3 Size and layout. Keep this page open: what you typed is only here.";
const line = () => screen.queryByText(/Keep this page open/)?.textContent ?? null;
const notice = (offline: ChecklistGroupPath[]) => inChecklist(<AutosaveNotice />, null, pageController({ autosave: { ...NO_AUTOSAVE, offline } }));

describe("AutosaveNotice (survey-checklist autosave spec, section 5)", () => {
  beforeEach(() => {
    Object.assign(shown, { tab: "edit", offline: [] });
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
  });

  it("notice_offline_namesTheGroups", () => {
    render(notice(["identification", "dimensions"]));
    expect(line()).toBe(LINE);
    expect(screen.getByRole("status").textContent).toBe(LINE);
  });

  it("notice_allSaved_isGone", () => {
    const { rerender } = render(notice(["dimensions"]));
    expect(line()).not.toBeNull();
    rerender(notice([]));
    expect(line()).toBeNull();
  });

  it.each(["edit", "preview"])("notice_showsOnEveryTab: %s", async (tab) => {
    Object.assign(shown, { tab, offline: ["identification", "dimensions"] });
    const calls = { getLeadSurvey: () => new Promise<never>(() => undefined), listWards: () => new Promise<never>(() => undefined) };
    await act(async () =>
      void render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
          <SurveyCallsProvider value={calls}>
            <ChecklistPage leadId={PHOTO_VIEW.leadId ?? ""} checklistId={PHOTO_VIEW.id ?? ""} />
          </SurveyCallsProvider>
        </NextIntlClientProvider>,
      ),
    );
    expect(line()).toBe(LINE);
  });
});
