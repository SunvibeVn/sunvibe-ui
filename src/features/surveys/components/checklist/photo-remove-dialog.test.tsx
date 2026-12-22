import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";

import { A } from "../../lib/checklist/fixtures.test-support";
import type { PhotoCard } from "../../lib/checklist/media-panel-model";

import { type ChecklistController, ChecklistProvider } from "./checklist-context";
import { type MediaCommandOutcome, type MediaController, MediaProvider } from "./media-context";
import { PhotoRemoveDialog } from "./photo-remove-dialog";

const PHOTO: PhotoCard = {
  id: "M1",
  mediaNo: 4,
  category: "EXTERIOR_ACCESS",
  spaceId: null,
  badge: "ready",
  statusReason: null,
  caption: null,
  uploadedAs: null,
  uploadedByName: "Anh Sale",
  carriedFromChecklistNo: null,
  held: null,
  showImage: true,
  canView: true,
  canRemove: true,
  canHold: false,
  canRelease: false,
};

// jsdom draws no dialog.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
});

/** Only what the dialog reads of the two controllers. */
async function removeWith(outcome: MediaCommandOutcome) {
  const page = { userId: A, rules: { today: "2026-10-23", arrivalDate: "2026-10-23", viewerUserId: A } } as ChecklistController;
  const remove = vi.fn(() => Promise.resolve(outcome));
  const media = { itemOf: () => null, remove } as unknown as MediaController;
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ChecklistProvider value={page}>
        <MediaProvider value={media}>
          <PhotoRemoveDialog photo={PHOTO} onClose={onClose} />
        </MediaProvider>
      </ChecklistProvider>
    </NextIntlClientProvider>,
  );
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove", hidden: true })));
  expect(remove).toHaveBeenCalledTimes(1);
  return onClose;
}

describe("PhotoRemoveDialog: a removal that did not happen", () => {
  it("closes for a refusal the page answers itself", async () => {
    expect(await removeWith({ kind: "failed", error: { kind: "read-only" } })).toHaveBeenCalledTimes(1);
  });

  it("stays open and says why while the session cannot be restored: the page is still there (SV-191)", async () => {
    const onClose = await removeWith({ kind: "failed", error: { kind: "unavailable" } });
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "Nothing was sent: we couldn't reach the server to restore your session. Choose “Try again” at the top of the page, then do this again.",
      ),
    ).toBeTruthy();
  });
});
