import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { B } from "../../lib/checklist/fixtures.test-support";
import { mediaPanelModel } from "../../lib/checklist/media-panel-model";

import { inChecklist, mediaController, pageController, PHOTO_VIEW, photoList } from "./media-fixtures.test-support";
import { PhotosBody } from "./photos-panel";

const kept = [new Blob(["x"]), new Blob(["y"])];
const paused = mediaPanelModel(PHOTO_VIEW, photoList({ uploadEnabled: false, intakePaused: true }), pageController().userId);

describe("kept photos when the checklist takes none (SV-194)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("stay in sight with Discard only while uploads are paused", () => {
    const dropKept = vi.fn();
    render(inChecklist(<PhotosBody mode="edit" />, mediaController({ kept, dropKept, model: paused })));
    expect(screen.queryByLabelText("Take photo")).toBeNull();
    expect(screen.getByText("2 photos are kept here and not uploaded yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Upload/ })).toBeNull();

    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(dropKept).toHaveBeenCalledTimes(1);
  });

  it("stay in sight after another Sale took the checklist over, and on a read-only one", () => {
    const { unmount } = render(inChecklist(<PhotosBody mode="edit" />, mediaController({ kept }), pageController({ userId: B })));
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
    unmount();
    render(inChecklist(<PhotosBody mode="readOnly" />, mediaController({ kept })));
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
  });

  it("show once beside the form, and nothing shows when none is kept", () => {
    const { unmount } = render(inChecklist(<PhotosBody mode="edit" />, mediaController({ kept })));
    expect(screen.getAllByRole("button", { name: "Discard" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Upload 2 photos" })).toBeTruthy();
    unmount();
    render(inChecklist(<PhotosBody mode="edit" />, mediaController({ model: paused })));
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
  });
});
