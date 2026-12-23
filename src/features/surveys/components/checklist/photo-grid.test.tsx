import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

import { A, B } from "../../lib/checklist/fixtures.test-support";
import { mediaPanelModel } from "../../lib/checklist/media-panel-model";
import type { MediaItem } from "../../types";

import type { MediaCommandOutcome } from "./media-context";
import { inChecklist, mediaController, PHOTO_VIEW, photoItem, photoList } from "./media-fixtures.test-support";
import { PhotoGrid } from "./photo-grid";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const photo = (overrides: Partial<MediaItem> = {}): MediaItem => ({
  ...photoItem("M1", "READY"),
  uploadedByUserId: A,
  uploadedByName: "Anh Sale",
  ...overrides,
});

/** The grid as this list shows it. */
function gridOf(items: MediaItem[], remove?: () => Promise<MediaCommandOutcome>) {
  const list = photoList({ items });
  const model = mediaPanelModel(PHOTO_VIEW, list, A);
  const itemOf = (id: string) => items.find((item) => item.id === id) ?? null;
  return inChecklist(<PhotoGrid model={model} mode="edit" />, mediaController({ list, model, itemOf, ...(remove === undefined ? {} : { remove }) }));
}

function openRemove(items: MediaItem[]) {
  const view = render(gridOf(items));
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  return { view, dialog: screen.getByRole("dialog") };
}

describe("PhotoGrid, the viewer closes when its photo goes (SV-422)", () => {
  it("photoGoneWhileViewed_focusOnAControlNearIt", async () => {
    const first = photo({ contentAvailable: true });
    const second = photo({ id: "M2", mediaNo: 2, contentAvailable: true });
    const third = photo({ id: "M3", mediaNo: 3, contentAvailable: true });
    const view = render(gridOf([first, second, third]));
    const open = screen.getByRole("button", { name: "Open photo #2" });
    open.focus();
    fireEvent.click(open);
    expect(screen.getByRole("dialog")).toBeTruthy();
    view.rerender(gridOf([first, third]));
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open photo #3" }));
  });
});

describe("PhotoGrid, the Remove dialog follows the list (SV-074)", () => {
  it("photoHeldMeanwhile_saysWhatTheListSaysNow", () => {
    const { view, dialog } = openRemove([photo()]);
    expect(within(dialog).queryByText(/held by an administrator/)).toBeNull();
    view.rerender(gridOf([photo({ held: { at: "2026-11-03T02:00:00Z" } })]));
    expect(within(screen.getByRole("dialog")).getByText(/held by an administrator/)).toBeTruthy();
  });

  it("theListNoLongerNamesTheUploader_theDialogDoesNotEither", () => {
    const other = photo({ uploadedByUserId: B });
    const { view, dialog } = openRemove([other]);
    expect(within(dialog).getByText(/Anh Sale/)).toBeTruthy();
    view.rerender(gridOf([{ ...other, uploadedByName: undefined }]));
    expect(within(screen.getByRole("dialog")).queryByText(/Anh Sale/)).toBeNull();
  });

  it("anAnswerForAPhotoThatIsGone_leavesTheDialogOfAnotherOpen", async () => {
    let answer!: (outcome: MediaCommandOutcome) => void;
    const remove = () => new Promise<MediaCommandOutcome>((resolve) => (answer = resolve));
    const second = photo({ id: "M2", mediaNo: 2 });
    const view = render(gridOf([photo(), second], remove));
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    // The list says it first, so that dialog closes; the next one opens before the answer of the removal.
    view.rerender(gridOf([second], remove));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await act(async () => answer({ kind: "done" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("photoGoneFromTheList_closesForGood", () => {
    const { view } = openRemove([photo()]);
    view.rerender(gridOf([]));
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(gridOf([photo()]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
