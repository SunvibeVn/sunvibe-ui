import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { DownloadResult } from "../../lib/checklist/media-object-urls";
import type { PhotoCard } from "../../lib/checklist/media-panel-model";

import { inChecklist, mediaController } from "./media-fixtures.test-support";
import { PhotoViewer } from "./photo-viewer";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const PHOTO: PhotoCard = {
  id: "M1",
  mediaNo: 1,
  category: "DETAIL",
  spaceId: null,
  badge: "ready",
  statusReason: null,
  caption: null,
  uploadedAs: null,
  uploadedByName: null,
  carriedFromChecklistNo: null,
  held: null,
  showImage: true,
  canView: true,
  canRemove: false,
  canHold: false,
  canRelease: false,
};

describe("PhotoViewer (survey-media spec 6.2)", () => {
  it("stops the download on its way when the viewer closes (SV-074 a)", () => {
    const download = vi.fn(() => new Promise<DownloadResult>(() => undefined));
    const cancelDownload = vi.fn();
    const media = mediaController({ download, cancelDownload });
    const viewer = <PhotoViewer photo={PHOTO} spaceCode={null} onClose={() => undefined} />;
    const { rerender, unmount } = render(inChecklist(viewer, media));
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(download).toHaveBeenCalledWith("M1");
    // The photos on screen changing (another list, another image) is no reason to stop it.
    rerender(inChecklist(viewer, { ...media }));
    expect(cancelDownload).not.toHaveBeenCalled();
    unmount();
    expect(cancelDownload).toHaveBeenCalledWith("M1");
  });
});
