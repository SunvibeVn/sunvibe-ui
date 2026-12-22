"use client";

import { createContext, useContext } from "react";

import type { DownloadResult, ImageEntry } from "../../lib/checklist/media-object-urls";
import type { MediaPanelModel } from "../../lib/checklist/media-panel-model";
import type { QueueHold, UploadPlacement, UploadRow } from "../../lib/checklist/media-upload-queue";
import type { MediaUiError } from "../../lib/media-ui-error";
import type { MediaHoldReason, MediaItem, MediaList, MediaRemovalInput, MediaVariant } from "../../types";

/** What a photo command gave the part that sent it; page-level outcomes (404, read-only) are handled already. */
export type MediaCommandOutcome = { kind: "done" } | { kind: "failed"; error: MediaUiError };

/** The photos of the checklist on screen (survey-media spec 6.2). Exists only while `media.available` is true. */
export type MediaController = {
  list: MediaList | null;
  model: MediaPanelModel | null;
  /** The first list read failed (nothing shown yet). */
  loadError: MediaUiError | null;
  /** The hold of the uploader's queue; its rows are apart (`useUploadRows`). */
  hold: QueueHold | null;
  /** Files picked before their category (or with a caption to correct): in page memory until uploaded or dropped (SV-194). */
  kept: readonly Blob[];
  /** A file is not on the server yet: on its way, kept, or failed and worth another try (the leave guard asks first). */
  uploading: boolean;
  addFiles(files: readonly Blob[], placement: UploadPlacement): void;
  keepFiles(files: readonly Blob[]): void;
  dropKept(): void;
  uploadAgain(rowId: string): void;
  /** "Try again": the same photo's bytes again, for a row whose record still awaits content. */
  tryAgain(rowId: string): void;
  /** Every file another try can help (`rowsToRetry`), sent again in one go (SV-195). */
  retryAll(): void;
  cancelRow(rowId: string): void;
  /** The list's photo with this id, in any of its three lists. */
  itemOf(mediaId: string): MediaItem | null;
  remove(mediaId: string, correction: MediaRemovalInput["correction"]): Promise<MediaCommandOutcome>;
  /** A carried photo leaves this revision and stays in the earlier one (survey-checklist submission 4.6). */
  deselect(mediaId: string, correction: MediaRemovalInput["correction"]): Promise<MediaCommandOutcome>;
  /** ADMIN security hold and its release (A-23), on any checklist state. */
  holdPhoto(mediaId: string, reason: MediaHoldReason): Promise<MediaCommandOutcome>;
  releasePhoto(mediaId: string): Promise<MediaCommandOutcome>;
  reloadList(): void;
  /** The image of a variant in page memory (an object URL), if read; `requestImage` reads it (A-24, A-25). */
  image(mediaId: string, variant: MediaVariant): ImageEntry | undefined;
  /** Grows when image reads may start again (after a 403, 404 or pagehide, once a list read confirmed access). */
  imageEpoch: number;
  /** Stable across renders. */
  /** `otherVisit`: the matching photo of another visit, which this checklist's list does not hold (SM-FE-04). */
  requestImage(mediaId: string, variant: MediaVariant, options?: { otherVisit?: boolean }): void;
  /** A part shows another visit's matching photo: its image stays until as many parts called `releaseImage`. */
  retainImage(mediaId: string): void;
  /** That part went: with the last one its image goes too. */
  releaseImage(mediaId: string): void;
  /** Reads the full file for a download; `releaseDownload` revokes its URL once the browser took it. */
  download(mediaId: string): Promise<DownloadResult>;
  /** The part that asked for the download went: the read on its way stops (SV-074 a). Stable across renders. */
  cancelDownload(mediaId: string): void;
  releaseDownload(url: string): void;
};

const MediaContext = createContext<MediaController | null>(null);

export const MediaProvider = MediaContext.Provider;

/** The photos controller, or null when photos are not available on this checklist (A-1). */
export function useChecklistMedia(): MediaController | null {
  return useContext(MediaContext);
}

const NO_ROWS: readonly UploadRow[] = [];
const UploadRowsContext = createContext(NO_ROWS);

export const UploadRowsProvider = UploadRowsContext.Provider;

/**
 * The uploader's rows. Apart from the controller because every progress event of an upload changes them: only the part
 * that lists them renders again, not each panel of the checklist that asks for the photos (SV-258).
 */
export function useUploadRows(): readonly UploadRow[] {
  return useContext(UploadRowsContext);
}
