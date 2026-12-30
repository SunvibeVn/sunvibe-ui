import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingRevisionChange, ListingRevisionDetail } from "../types";

// The edge only: the revision calls the panel makes here, so no request leaves the test.
vi.mock("../services/revision-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/revision-api")>()),
  getListingRevision: vi.fn(),
  saveListingRevisionContent: vi.fn(),
  submitListingRevision: vi.fn(),
  getListingTermsSources: vi.fn(),
}));

import {
  getListingRevision,
  getListingTermsSources,
  saveListingRevisionContent,
  submitListingRevision,
} from "../services/revision-api";

import { RevisionPanel } from "./revision-panel";

const r = en.ListingPublish.revision;
const LISTING_ID = "01JG000000000000000000000L";

const DRAFT: ListingRevisionDetail = {
  listingId: LISTING_ID,
  revisionNo: 1,
  status: "DRAFT",
  createdAt: "2026-11-20T03:15:00Z",
  updatedAt: "2026-11-21T03:15:00Z",
  title: "Phòng trọ",
  description: null,
  features: {
    furnishing: null,
    airConditioner: false,
    waterHeater: false,
    fridge: false,
    washingMachine: null,
    kitchen: null,
    balcony: false,
    elevator: false,
    motorbikeParking: false,
    carParking: false,
    internet: false,
    pets: null,
    noSharedLandlord: false,
    flexibleHours: false,
  },
  termsSnapshot: null,
  unitSnapshot: null,
  submittedAt: null,
  dataVersion: 4,
  problems: [],
};

const answered = (data: ListingRevisionDetail): ApiResult<ListingRevisionDetail> => ({ ok: true, status: 200, replayed: false, data });
const change = (status: ListingRevisionChange["status"], dataVersion: number): ApiResult<ListingRevisionChange> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, revisionNo: 1, status, dataVersion },
});

// In the panel, its one caller: the press has to meet the buttons as React enables them.
describe("useRevisionCommand", () => {
  beforeEach(() => {
    for (const call of [getListingRevision, saveListingRevisionContent, submitListingRevision]) vi.mocked(call).mockReset();
    vi.mocked(getListingTermsSources).mockReturnValue(new Promise(() => undefined));
  });

  it.each([
    { command: "Save draft", waitingName: r.saving, call: saveListingRevisionContent, sends: [LISTING_ID, 1, expect.objectContaining({ dataVersion: 5 })] },
    { command: "Submit for review", waitingName: r.submit, call: submitListingRevision, sends: [LISTING_ID, 1, 5] },
  ])("useRevisionCommand_pressAsSoonAsEnabled_isSent: $command pressed the moment the re-read enables it is sent, not dropped, with the new data version", async ({ waitingName, call, sends }) => {
    let answerReread: (result: ApiResult<ListingRevisionDetail>) => void = () => undefined;
    vi.mocked(getListingRevision)
      .mockReturnValue(new Promise(() => undefined))
      .mockResolvedValueOnce(answered(DRAFT))
      .mockReturnValueOnce(new Promise((resolve) => (answerReread = resolve)));
    vi.mocked(saveListingRevisionContent).mockResolvedValue(change("DRAFT", 5));
    vi.mocked(submitListingRevision).mockResolvedValue(change("PENDING_REVIEW", 6));
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <RevisionPanel
          listingId={LISTING_ID}
          panel={{ openRevisionNo: 1, dataVersion: 4, viewerMayDraft: true }}
          listingRereading={false}
          onListingChanged={() => undefined}
          onUnknown={async () => true}
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: r.saveDraft }));
    await waitFor(() => expect(getListingRevision).toHaveBeenCalledTimes(2));
    vi.mocked(call).mockClear();

    const button = screen.getByRole("button", { name: waitingName }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    // The observer hears the change right after React made it, before any effect that React puts off.
    const pressed = new Promise<void>((done) => {
      const watch = new MutationObserver(() => {
        if (button.disabled) return;
        watch.disconnect();
        button.click();
        done();
      });
      watch.observe(button, { attributes: true });
    });
    answerReread(answered({ ...DRAFT, dataVersion: 5 }));
    await waitFor(() => pressed);
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    expect(call).toHaveBeenCalledWith(...sends);
  });
});
