import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { UploadRow } from "../../lib/checklist/media-upload-queue";
import type { MediaItem } from "../../types";

import { inChecklist, mediaController, photoItem, uploadRow } from "./media-fixtures.test-support";
import { PhotoUploadRows } from "./photo-upload-row";

function setup(rows: UploadRow[], items: MediaItem[] = []) {
  const tryAgain = vi.fn();
  const uploadAgain = vi.fn();
  const cancelRow = vi.fn();
  const retryAll = vi.fn();
  const itemOf = (id: string) => items.find((item) => item.id === id) ?? null;
  render(inChecklist(<PhotoUploadRows />, mediaController({ rows, itemOf, tryAgain, uploadAgain, cancelRow, retryAll })));
  return { tryAgain, uploadAgain, cancelRow, retryAll };
}

const buttons = () => screen.queryAllByRole("button").map((button) => button.textContent);

describe("PhotoUploadRows (survey-media spec 6.2 Uploader; SM-27)", () => {
  it("shows nothing without a row", () => {
    setup([]);
    expect(screen.queryByText("Uploads")).toBeNull();
  });

  it("a file on its way can only be cancelled", () => {
    const { cancelRow } = setup([uploadRow({ state: "uploading", mediaId: "M1", progress: { sent: 1, total: 4 } })]);
    expect(buttons()).toEqual(["Cancel"]);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancelRow).toHaveBeenCalledWith("upload-1");
  });

  it("a failed file whose record still awaits its bytes is tried again as the same photo", () => {
    const { tryAgain, uploadAgain } = setup(
      [uploadRow({ state: "failed", mediaId: "M1", error: { kind: "state-unknown" }, giveUp: true })],
      [photoItem("M1", "AWAITING_CONTENT")],
    );
    expect(screen.getByText("Try again later.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledWith("upload-1");
    expect(uploadAgain).not.toHaveBeenCalled();
  });

  it("a file whose create lost its answer is tried again with its own key, never as a new photo (SV-192)", () => {
    const { tryAgain, uploadAgain } = setup([
      uploadRow({ state: "failed", mediaId: null, error: { kind: "state-unknown" }, giveUp: true }),
    ]);
    expect(buttons()).toEqual(["Try again", "Dismiss"]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledWith("upload-1");
    expect(uploadAgain).not.toHaveBeenCalled();
  });

  it("a photo that can no longer be finished, or was not accepted, is uploaded as a new photo", () => {
    const { uploadAgain } = setup(
      [
        uploadRow({ id: "a", state: "failed", mediaId: "M1", error: { kind: "upload-again" } }),
        uploadRow({ id: "b", state: "processing", mediaId: "M2" }),
      ],
      [photoItem("M1", "UPLOAD_EXPIRED"), photoItem("M2", "REJECTED")],
    );
    for (const button of screen.getAllByRole("button", { name: "Upload again" })) fireEvent.click(button);
    expect(uploadAgain.mock.calls).toEqual([["a"], ["b"]]);
  });

  it("a file that waits for the connection says it goes on by itself, and can be tried now (SV-195)", () => {
    const { tryAgain } = setup([uploadRow({ state: "offline" })]);
    expect(screen.getAllByText("Waiting for the server. The upload goes on when it answers.").length).toBeGreaterThan(0);
    expect(buttons()).toEqual(["Try again", "Cancel"]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledWith("upload-1");
  });

  it("one button tries every file again, shown from two files another try can help (SV-195)", () => {
    const lost = { state: "failed", error: { kind: "state-unknown" }, giveUp: true } as const;
    const { retryAll } = setup([
      uploadRow({ id: "a", ...lost }),
      uploadRow({ id: "b", ...lost }),
      uploadRow({ id: "c", state: "failed", error: { kind: "duplicate", matchingMediaId: null } }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Try all again (2)" }));
    expect(retryAll).toHaveBeenCalledTimes(1);
  });

  it("has no button for all with a single such file", () => {
    setup([uploadRow({ id: "a", state: "offline" }), uploadRow({ id: "b", state: "uploading" })]);
    expect(screen.queryByRole("button", { name: /^Try all/ })).toBeNull();
  });

  it("a duplicate links to the matching photo", () => {
    setup([uploadRow({ state: "failed", error: { kind: "duplicate", matchingMediaId: "M9" } })]);
    expect(screen.getByText("This photo is already in the checklist.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show the matching photo" }).getAttribute("href")).toBe("#photo-M9");
    expect(buttons()).toEqual(["Upload again", "Dismiss"]);
  });
});

describe("PhotoUploadRows, the match of another visit (SV-074 c)", () => {
  it("eachRowSaysItShowsTheMatch_andThatItWent", () => {
    const retainImage = vi.fn();
    const releaseImage = vi.fn();
    const error = { kind: "other-visit" as const, matchingMediaId: "OTHER" };
    const both = [uploadRow({ id: "a", state: "failed", error }), uploadRow({ id: "b", state: "failed", error })];
    const at = (rows: UploadRow[]) => inChecklist(<PhotoUploadRows />, mediaController({ rows, retainImage, releaseImage }));
    const { rerender } = render(at(both));
    expect(retainImage.mock.calls).toEqual([["OTHER"], ["OTHER"]]);
    rerender(at([both[1]]));
    expect(releaseImage.mock.calls).toEqual([["OTHER"]]);
  });
});
