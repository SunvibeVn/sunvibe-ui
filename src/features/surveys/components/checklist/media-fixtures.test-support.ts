import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, createElement, type FunctionComponent, type ReactNode } from "react";

import en from "@/i18n/messages/en.json";

import { tabDrafts } from "@/features/lead-shared/client";

import { checklistDraftKey, readChecklistDraft } from "../../lib/checklist/checklist-draft";
import { A, emptyContent, P1, viewOf } from "../../lib/checklist/fixtures.test-support";
import { mediaPanelModel } from "../../lib/checklist/media-panel-model";
import type { UploadRow } from "../../lib/checklist/media-upload-queue";
import type { MediaItem, MediaList } from "../../types";

import { type ChecklistController, ChecklistProvider, NO_AUTOSAVE } from "./checklist-context";
import { type MediaController, MediaProvider, UploadRowsProvider } from "./media-context";

// The checklist page and its photos around one part under test: spaces P1 and P2, held by A and editable for A, uploads
// open. Imported by tests only.

const noop = () => undefined;
const unused = () => Promise.reject(new Error("not part of this test"));

export const PHOTO_VIEW = viewOf(emptyContent("PARTS"), 1, { media: { available: true, uploadEnabled: true, setVersion: 3 } });

export function photoList(overrides: Partial<MediaList> = {}): MediaList {
  return {
    checklistId: "01JE2ECHECKLIST00000000001",
    setVersion: 3,
    basis: { identificationVersion: 1, conditionVersion: 1, checklistVersion: 1, stateEpoch: 1, viewDigest: "d" },
    uploadEnabled: true,
    servingEnabled: true,
    intakePaused: false,
    canHold: false,
    limits: { maxFileBytes: 20_971_520, maxSelected: 100, selectedCount: 0, maxPending: 20, pendingCount: 0 },
    coverage: [
      { spaceId: null, category: "EXTERIOR_ACCESS", state: "MISSING", readyCount: 0, notRequiredReason: null },
      { spaceId: null, category: "DETAIL", state: "OPTIONAL", readyCount: 0, notRequiredReason: null },
      { spaceId: P1, category: "DETAIL", state: "OPTIONAL", readyCount: 0, notRequiredReason: null },
    ],
    items: [],
    notAcceptedItems: [],
    removedItems: [],
    ...overrides,
  };
}

/** `turn` of a page on which nothing else runs: at once, on the view on screen and the stored draft. */
export const turnOf = (page: Pick<ChecklistController, "userId" | "leadId" | "checklistId" | "view">): ChecklistController["turn"] =>
  (group, run) => run({ view: page.view, draft: readChecklistDraft(tabDrafts.get(checklistDraftKey({ ...page, group })) ?? "") });

export function pageController(overrides: Partial<ChecklistController> = {}): ChecklistController {
  const page = { userId: A, leadId: PHOTO_VIEW.leadId ?? "", checklistId: PHOTO_VIEW.id ?? "", view: PHOTO_VIEW, ...overrides };
  return {
    userId: A,
    leadId: PHOTO_VIEW.leadId ?? "",
    checklistId: PHOTO_VIEW.id ?? "",
    view: PHOTO_VIEW,
    spaceCodes: new Map(),
    ctx: {} as ChecklistController["ctx"],
    rules: { today: "2026-10-23", arrivalDate: "2026-10-23", viewerUserId: A },
    locks: {} as ChecklistController["locks"],
    earlier: null,
    notKept: {},
    addNotKept: noop,
    clearNotKept: noop,
    message: null,
    turn: turnOf(page),
    save: unused,
    answers: {},
    autosave: NO_AUTOSAVE,
    takeOver: unused,
    submit: unused,
    decide: unused,
    fail: () => Promise.resolve(false),
    reload: () => Promise.resolve(undefined),
    accessLost: 0,
    ...overrides,
  };
}

/** The photos controller, with the uploader's rows that `inChecklist` gives apart from it. */
type MediaWithRows = MediaController & { rows?: readonly UploadRow[] };

export function mediaController(overrides: Partial<MediaWithRows> = {}): MediaWithRows {
  const list = photoList();
  return {
    list,
    model: mediaPanelModel(PHOTO_VIEW, list, A),
    loadError: null,
    hold: null,
    kept: [],
    uploading: false,
    addFiles: noop,
    keepFiles: noop,
    dropKept: noop,
    uploadAgain: noop,
    tryAgain: noop,
    retryAll: noop,
    cancelRow: noop,
    itemOf: () => null,
    remove: unused,
    deselect: unused,
    holdPhoto: unused,
    releasePhoto: unused,
    reloadList: noop,
    image: () => undefined,
    imageEpoch: 0,
    requestImage: noop,
    retainImage: noop,
    releaseImage: noop,
    download: unused,
    cancelDownload: noop,
    releaseDownload: noop,
    ...overrides,
  };
}

export function uploadRow(overrides: Partial<UploadRow> = {}): UploadRow {
  return {
    id: "upload-1",
    placement: { spaceId: null, category: "DETAIL", caption: null },
    sizeBytes: 1_048_576,
    uploadKey: "K1",
    mediaId: null,
    state: "waiting",
    progress: null,
    error: null,
    giveUp: false,
    ...overrides,
  };
}

export const photoItem = (id: string, status: MediaItem["status"]): MediaItem => ({ id, mediaNo: 1, status, spaceId: null, category: "DETAIL" });

/** `createElement` takes the children as arguments, which the provider's props ask for by name. */
const Messages = NextIntlClientProvider as FunctionComponent<Partial<ComponentProps<typeof NextIntlClientProvider>>>;

/** The part inside the workspace's English messages, the checklist page and its photos. */
export function inChecklist(part: ReactNode, media: MediaWithRows | null, page: ChecklistController = pageController()) {
  return createElement(
    Messages,
    { locale: "en", messages: en, timeZone: "Asia/Ho_Chi_Minh" },
    createElement(ChecklistProvider, { value: page }, createElement(MediaProvider, { value: media }, createElement(UploadRowsProvider, { value: media?.rows ?? [] }, part))),
  );
}
