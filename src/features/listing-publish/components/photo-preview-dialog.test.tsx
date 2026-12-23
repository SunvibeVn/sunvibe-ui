import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { PhotoImageState } from "../lib/photo-image-flow";
import type { PhotoTile } from "../lib/photo-model";

import { PhotoPreviewDialog } from "./photo-preview-dialog";

// jsdom has the dialog element but not its methods (as archive-dialog.test.tsx does).
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const TILE: PhotoTile = {
  photoId: "01JP000000000000000000000A",
  number: 2,
  labelKey: "photos.labels.KITCHEN",
  caption: "Bếp",
  capturedOn: "Dec 21, 2026",
  photographer: { key: "photos.staffMember" },
  statusKey: "photos.statuses.READY",
  noteKey: null,
  cover: false,
  notCovered: false,
  hasContent: true,
  showable: true,
};

describe("PhotoPreviewDialog (listing-publish E06-S13, spec section 6, S13-AC-19)", () => {
  it("photoPreviewDialog_eachImageState_itsText: named by the photo's space and number; it says that the photo loads, shows the picture, or says why it cannot, the hour's budget included; Close closes it", () => {
    const states: [PhotoImageState | null, string][] = [
      [null, "Loading the photo…"],
      [{ kind: "loading" }, "Loading the photo…"],
      [{ kind: "waiting" }, "Loading the photo…"],
      [{ kind: "budget" }, "You have opened many photos this hour. Try again in the next hour."],
      [{ kind: "unshowable" }, "This photo cannot be shown."],
      [{ kind: "unavailable" }, "Photos are temporarily unavailable."],
    ];
    const onClose = vi.fn();
    const dialogFor = (image: PhotoImageState | null) => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <PhotoPreviewDialog tile={TILE} image={image} onClose={onClose} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(dialogFor(null));
    const dialog = screen.getByRole("dialog", { name: "Kitchen, photo 2" });
    for (const [image, sentence] of states) {
      rerender(dialogFor(image));
      expect([within(dialog).getByRole("status").textContent, within(dialog).queryByRole("img")]).toEqual([sentence, null]);
    }
    rerender(dialogFor({ kind: "ready", url: "blob:7" }));
    expect(within(dialog).getByRole("img", { name: "Kitchen, photo 2" }).getAttribute("src")).toBe("blob:7");
    expect([within(dialog).queryByRole("status"), within(dialog).queryByRole("link")]).toEqual([null, null]);

    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
