import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, startTransition, useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

import type {
  ListingArchive,
  ListingDetail,
  ListingFreshness,
  ListingPhotoItem,
  ListingPublication,
  ListingRevisionDecision,
  ListingRevisionDetail,
  ListingRevisionPhotos,
  ListingStops,
} from "../types";

// The edges only: every read of the page and every command it can send, so no request leaves the test.
const edges = vi.hoisted(() => ({
  mocked: async (importOriginal: () => Promise<object>) =>
    Object.fromEntries(Object.entries(await importOriginal()).map(([name, value]) => [name, typeof value === "function" ? vi.fn() : value])),
}));
vi.mock("../services/listing-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/revision-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/freshness-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/review-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/publication-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/stop-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/archive-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/takedown-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/history-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/photo-api", (importOriginal) => edges.mocked(importOriginal));
vi.mock("../services/photo-image-transport", (importOriginal) => edges.mocked(importOriginal));

import { archiveListing, getListingArchive } from "../services/archive-api";
import { getListingFreshness, recordListingFreshness } from "../services/freshness-api";
import { getListingHistory } from "../services/history-api";
import { getListing } from "../services/listing-api";
import { getListingPhotoImage } from "../services/photo-image-transport";
import { arrangeListingPhotos, getListingPhotographers, getListingRevisionPhotos, removeListingPhoto } from "../services/photo-api";
import { getListingPublication, getListingRevisionPublicPreview, putListingRevisionLive } from "../services/publication-api";
import { copyListingRevision, getListingRevisionDecision } from "../services/review-api";
import {
  getListingRevision,
  getListingTermsSources,
  saveListingRevisionContent,
  startListingRevision,
  submitListingRevision,
  withdrawListingRevision,
} from "../services/revision-api";
import { getListingStops, pauseListing, reinstateListing, resumeListing, takeDownListing } from "../services/stop-api";
import { getListingEarlierListings, getListingTakedownMarks } from "../services/takedown-api";

import { ListingDetailView } from "./listing-detail-view";

// jsdom has the dialog element but not its methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const m = en.ListingPublish;
const LISTING_ID = "01JG000000000000000000000L";
const UNKNOWN = "We could not tell whether the change was saved. Check the page before you try again.";
const UNREAD = "We could not tell whether the change was saved, and the page could not be reloaded. Reload it before you try again.";
const BUSY = "The server could not take this request just now. Wait a moment, then try again.";

/** Everything the page reads, as one state of the server; a command that is stored brings another one. */
type Server = {
  listing: ListingDetail;
  stops: ListingStops;
  publication: ListingPublication;
  archive: ListingArchive;
  freshness: ListingFreshness;
  revision: ListingRevisionDetail;
  photos: ListingPhotoItem[];
};

const PHOTO: ListingPhotoItem = {
  photoId: "01JH00000000000000000000P1",
  status: "RECEIVED",
  spaceLabel: "BEDROOM",
  caption: "The bed.",
  capturedOn: "2026-11-20",
  photographerName: null,
  cover: false,
  processingDelayed: false,
  rejectionReason: null,
} as ListingPhotoItem;

const DRAFT: ListingRevisionDetail = {
  listingId: LISTING_ID,
  revisionNo: 2,
  status: "DRAFT",
  createdAt: "2026-11-20T03:15:00Z",
  updatedAt: "2026-11-21T03:15:00Z",
  title: "Room",
  description: null,
  features: {
    furnishing: null,
    airConditioner: true,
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
  dataVersion: 7,
  problems: [],
};
const PENDING: ListingRevisionDetail = { ...DRAFT, status: "PENDING_REVIEW", description: "A room.", submittedAt: "2026-11-21T03:00:00Z" };

const revision = (revisionNo: number, status: ListingDetail["revisions"][number]["status"]) => ({ revisionNo, status, createdAt: "2026-11-20T03:15:00Z" });

/** A Published listing with revision 1 live and returned revision 2, no draft open, read by its assigned Sale. */
const BASE: Server = {
  listing: {
    listingId: LISTING_ID,
    code: "TD-7K3M-Q9TX",
    state: "PUBLISHED",
    transactionType: "LONG_TERM_RENT",
    unitId: "01JE000000000000000000000U",
    agreementId: "01JF000000000000000000000A",
    createdAt: "2026-11-20T03:15:00Z",
    dataVersion: 7,
    viewerIsAssignedSale: true,
    openRevisionNo: null,
    revisions: [revision(2, "NEEDS_CHANGES"), revision(1, "LIVE")],
    hasOlderRevisions: false,
  },
  stops: {
    listingId: LISTING_ID,
    state: "PUBLISHED",
    dataVersion: 7,
    pause: null,
    takedown: null,
    liveRevisionNo: 1,
    approvedRevisionNo: null,
    viewerMayPause: true,
    viewerMayResume: false,
    viewerMayTakeDown: true,
    viewerMayReinstate: false,
    reinstateNotEligibleReasons: [],
  },
  publication: {
    listingId: LISTING_ID,
    state: "PUBLISHED",
    dataVersion: 7,
    live: { revisionNo: 1, wentLiveAt: "2026-11-22T03:00:00Z", display: { holds: true, reasons: [], reasonGroups: [] } },
    approved: null,
    viewerMayPutLive: false,
    viewerMayCopy: false,
  },
  archive: { archived: false, reasonGroup: null, note: null, archivedAt: null, bySystem: null, stateBefore: null, viewerMayArchive: true },
  freshness: {
    listingId: LISTING_ID,
    confirmedOn: null,
    reconfirmFrom: null,
    validThrough: null,
    reconfirmationDue: false,
    deadlinePassed: false,
    latest: null,
  },
  revision: DRAFT,
  photos: [],
};
const PAUSE = { reasonGroup: "CONTENT_EDIT", note: "New photos.", pausedAt: "2026-11-29T02:00:00Z" } as const;
const TAKEDOWN = { reasonGroup: "COMPLAINT", note: "A wrong price.", takenDownAt: "2026-11-29T03:00:00Z", stateBefore: "PUBLISHED" } as const;
const PAUSED: Server = { ...BASE, stops: { ...BASE.stops, state: "PAUSED", pause: PAUSE, viewerMayPause: false, viewerMayResume: true } };
const TAKEN_DOWN: Server = {
  ...BASE,
  stops: { ...BASE.stops, state: "URGENTLY_UNPUBLISHED", takedown: TAKEDOWN, viewerMayPause: false, viewerMayTakeDown: false, viewerMayReinstate: true },
};
const ARCHIVED: Server = {
  ...BASE,
  archive: { ...BASE.archive, archived: true, reasonGroup: "UNIT_LET", archivedAt: "2026-11-30T03:12:00Z", bySystem: false, stateBefore: "PUBLISHED", viewerMayArchive: false },
};
const RECORDED: Server = {
  ...BASE,
  freshness: {
    ...BASE.freshness,
    latest: {
      contactDate: "2026-12-01",
      recordedAt: "2026-12-01T02:10:00Z",
      channel: "CALL",
      outcome: "UNREACHABLE",
      termsStillApply: null,
      unitUnchanged: null,
      valid: false,
      note: "Called twice.",
    },
  },
};
const WAITING: Server = {
  ...BASE,
  publication: {
    ...BASE.publication,
    approved: { revisionNo: 3, termsSource: "IN_EFFECT", display: { holds: true, reasons: [], reasonGroups: [] } },
    viewerMayPutLive: true,
  },
};
const DRAFTING: Server = { ...BASE, listing: { ...BASE.listing, openRevisionNo: 2, revisions: [revision(2, "DRAFT"), revision(1, "LIVE")] } };
const COPIED: Server = { ...BASE, listing: { ...BASE.listing, openRevisionNo: 3, revisions: [revision(3, "DRAFT"), ...BASE.listing.revisions] } };
const SUBMITTED: Server = {
  ...DRAFTING,
  listing: { ...DRAFTING.listing, revisions: [revision(2, "PENDING_REVIEW"), revision(1, "LIVE")] },
  revision: PENDING,
};
const WITHDRAWN: Server = { ...BASE, listing: { ...BASE.listing, revisions: [revision(2, "CANCELLED"), revision(1, "LIVE")] } };
const RETURNED: ListingRevisionDecision = {
  outcome: "NEEDS_CHANGES",
  decidedAt: "2026-11-22T03:00:00Z",
  checklistVersion: null,
  changeReasons: ["MISSING_INFORMATION"],
  notAcceptedPhotoIds: [],
  rejectionGroup: null,
  note: null,
};

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string, more: { retryAfterSeconds?: number } = {}): ApiResult<never> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: [],
  ...more,
});
const never = () => new Promise<never>(() => undefined);

/** The server's state the reads answer; `away`: none of them brings an answer. `version` is the listing's data version. */
let server: Server = BASE;
let version = 7;
let away = false;
/** Set to hold every read until it is let go. */
let gate: Promise<void> | null = null;
const reads = (of: () => unknown) => async () => {
  await gate;
  return away ? ({ ok: false, kind: "network" } as const) : ok(of());
};
/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T = void>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const region = (name: string) => within(screen.getByRole("region", { name }));
const dialog = () => within(screen.getByRole("dialog"));
type Scope = { getByRole: typeof screen.getByRole; queryByRole: typeof screen.queryByRole };
const button = (scope: Scope, name: string) => scope.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (scope: Scope, name: string) => fireEvent.click(scope.getByRole("button", { name }));
const noteOf = (label: string) => dialog().getByLabelText(label) as HTMLTextAreaElement;
const write = (label: string, value: string) => fireEvent.change(noteOf(label), { target: { value } });

type Command = {
  name: string;
  before: Server;
  /** The server once the command was stored. */
  stored: Server;
  call: Mock;
  /** Opens the form and fills it. */
  fill: () => void;
  /** The button that sends; null once the page no longer offers the command. */
  send: () => HTMLButtonElement | null;
  /** What was typed is still in the form; left out where nothing is typed. */
  kept?: () => void;
  /** Closes the form without sending; only for a form that can be closed, which `opener` opens again. */
  leave?: { press: () => void; opener: () => HTMLButtonElement | null };
  /** The region, the sentence and the button of a read that failed, where the page has its own for it. */
  unread?: { inside: string; sentence: string; again: string };
};
const mock = (call: unknown) => call as Mock;
const reason = (name: string) => fireEvent.click(dialog().getByRole("radio", { name }));
const r = m.revision;
const REVISION_UNREAD = { inside: r.heading, sentence: r.rereadFailed, again: r.retry };
const titleField = () => region(r.heading).getByRole("textbox", { name: r.title }) as HTMLInputElement;

const COMMANDS: Command[] = [
  {
    name: "pause",
    before: BASE,
    stored: PAUSED,
    call: mock(pauseListing),
    fill: () => {
      press(region(m.stops.title), m.stops.actions.pause);
      reason(m.stops.pauseReasons.CONTENT_EDIT);
      write(m.stops.dialog.note, "New photos.");
    },
    send: () => (screen.queryByRole("dialog") === null ? null : button(dialog(), m.stops.actions.pause)),
    kept: () => expect(noteOf(m.stops.dialog.note).value).toBe("New photos."),
    leave: { press: () => press(dialog(), m.stops.actions.cancel), opener: () => button(region(m.stops.title), m.stops.actions.pause) },
  },
  {
    name: "urgent unpublish",
    before: BASE,
    stored: TAKEN_DOWN,
    call: mock(takeDownListing),
    fill: () => {
      press(region(m.stops.title), m.stops.actions.takeDown);
      reason(m.stops.takedownReasons.COMPLAINT);
      write(m.stops.dialog.note, "A wrong price.");
    },
    send: () => (screen.queryByRole("dialog") === null ? null : button(dialog(), m.stops.actions.takeDown)),
    kept: () => expect(noteOf(m.stops.dialog.note).value).toBe("A wrong price."),
    leave: { press: () => press(dialog(), m.stops.actions.cancel), opener: () => button(region(m.stops.title), m.stops.actions.takeDown) },
  },
  {
    name: "reinstate",
    before: TAKEN_DOWN,
    stored: BASE,
    call: mock(reinstateListing),
    fill: () => {
      press(region(m.stops.title), m.stops.actions.reinstate);
      write(m.stops.dialog.note, "Settled.");
    },
    send: () => (screen.queryByRole("dialog") === null ? null : button(dialog(), m.stops.actions.reinstate)),
    kept: () => expect(noteOf(m.stops.dialog.note).value).toBe("Settled."),
    leave: { press: () => press(dialog(), m.stops.actions.cancel), opener: () => button(region(m.stops.title), m.stops.actions.reinstate) },
  },
  {
    name: "resume",
    before: PAUSED,
    stored: BASE,
    call: mock(resumeListing),
    fill: () => undefined,
    // "Resume" asks first; the page that comes back after an answer asks again.
    send: () => {
      const stops = region(m.stops.title);
      const ask = button(stops, m.stops.actions.resume);
      if (ask !== null && !ask.disabled && button(stops, m.stops.actions.keepPaused) === null) fireEvent.click(ask);
      return button(region(m.stops.title), m.stops.actions.resume);
    },
  },
  {
    name: "archive",
    before: BASE,
    stored: ARCHIVED,
    call: mock(archiveListing),
    fill: () => {
      press(region(m.archive.title), m.archive.open);
      reason(m.archive.groups.UNIT_LET);
      write(m.archive.dialog.note, "Let since Monday.");
    },
    send: () => (screen.queryByRole("dialog") === null ? null : button(dialog(), m.archive.dialog.submit)),
    kept: () => expect(noteOf(m.archive.dialog.note).value).toBe("Let since Monday."),
    leave: { press: () => press(dialog(), m.archive.dialog.cancel), opener: () => button(region(m.archive.title), m.archive.open) },
  },
  {
    name: "record a contact",
    before: BASE,
    stored: RECORDED,
    call: mock(recordListingFreshness),
    fill: () => {
      press(region(m.freshness.heading), m.freshness.record);
      fireEvent.click(region(m.freshness.heading).getByRole("radio", { name: m.freshness.channels.CALL }));
      fireEvent.click(region(m.freshness.heading).getByRole("radio", { name: m.freshness.outcomes.UNREACHABLE }));
      fireEvent.change(region(m.freshness.heading).getByLabelText(m.freshness.form.note), { target: { value: "Called twice." } });
    },
    send: () => button(region(m.freshness.heading), m.freshness.form.save),
    kept: () => expect((region(m.freshness.heading).getByLabelText(m.freshness.form.note) as HTMLTextAreaElement).value).toBe("Called twice."),
    leave: { press: () => press(region(m.freshness.heading), m.freshness.form.cancel), opener: () => button(region(m.freshness.heading), m.freshness.record) },
  },
  {
    name: "put live",
    before: WAITING,
    stored: BASE,
    call: mock(putListingRevisionLive),
    fill: () => undefined,
    send: () => button(region(m.publication.title), m.publication.putLive),
  },
  {
    name: "copy the live revision",
    before: { ...BASE, publication: { ...BASE.publication, viewerMayCopy: true } },
    stored: COPIED,
    call: mock(copyListingRevision),
    fill: () => undefined,
    send: () => button(region(m.publication.title), m.decision.copy),
  },
  {
    name: "copy the returned revision",
    before: BASE,
    stored: COPIED,
    call: mock(copyListingRevision),
    fill: () => undefined,
    send: () => button(region(m.decision.heading), m.decision.copy),
  },
  {
    name: "start a draft",
    before: BASE,
    stored: COPIED,
    call: mock(startListingRevision),
    fill: () => undefined,
    send: () => button(region(r.heading), r.start),
    unread: REVISION_UNREAD,
  },
  {
    name: "save the draft",
    before: DRAFTING,
    stored: SUBMITTED,
    call: mock(saveListingRevisionContent),
    fill: () => fireEvent.change(titleField(), { target: { value: "A room near the school" } }),
    send: () => button(region(r.heading), r.saveDraft),
    kept: () => expect(titleField().value).toBe("A room near the school"),
    unread: REVISION_UNREAD,
  },
  {
    name: "submit for review",
    before: DRAFTING,
    stored: SUBMITTED,
    call: mock(submitListingRevision),
    fill: () => undefined,
    send: () => button(region(r.heading), r.submit),
    unread: REVISION_UNREAD,
  },
  {
    name: "withdraw",
    before: SUBMITTED,
    stored: WITHDRAWN,
    call: mock(withdrawListingRevision),
    fill: () => undefined,
    send: () => {
      const ask = button(region(r.heading), r.withdraw);
      if (ask !== null && !ask.disabled && ask.closest("fieldset")?.disabled !== true) fireEvent.click(ask);
      return button(region(r.heading), r.withdrawYes) ?? button(region(r.heading), r.withdraw);
    },
    unread: REVISION_UNREAD,
  },
];

/** A button nobody can press: its own `disabled`, or that of the group around it. */
const isHeld = (element: HTMLButtonElement | null) => element === null || element.matches(":disabled");
/** Lets every answer already given reach the screen. */
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

/** Something outside the page that moves in a transition, as every link of the app does. */
function Elsewhere() {
  const [moved, setMoved] = useState(false);
  return <button onClick={() => startTransition(() => setMoved(true))}>{moved ? "Elsewhere" : "Go elsewhere"}</button>;
}
const page = (mode: "visible" | "hidden" = "visible") => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <Elsewhere />
    <Activity mode={mode}>
      <ListingDetailView listingId={LISTING_ID} />
    </Activity>
  </NextIntlClientProvider>
);
async function renderPage(before: Server) {
  server = before;
  const view = render(page());
  await screen.findByRole("heading", { level: 1 });
  await settle();
  return { show: (mode: "visible" | "hidden") => view.rerender(page(mode)), leave: () => view.rerender(<Elsewhere />) };
}
const named = (name: string) => COMMANDS.find((command) => command.name === name) as Command;
async function sendOnce(command: Command) {
  await waitFor(() => expect(isHeld(command.send())).toBe(false));
  fireEvent.click(command.send() as HTMLButtonElement);
  await waitFor(() => expect(command.call).toHaveBeenCalledTimes(1));
  await settle();
}

const LOST: [string, () => Promise<unknown>][] = [
  ["no answer", async () => ({ ok: false, kind: "network" })],
  ["500", async () => http(500, "INTERNAL_ERROR")],
  ["another 503", async () => http(503, "SERVICE_UNAVAILABLE")],
];

describe("ListingDetailView, an answer that does not say what became of the command (SV-523)", () => {
  beforeEach(() => {
    version = 7;
    away = false;
    gate = null;
    for (const { call } of COMMANDS) call.mockReset();
    mock(getListing).mockImplementation(reads(() => ({ ...server.listing, dataVersion: version })));
    mock(getListingStops).mockImplementation(reads(() => ({ ...server.stops, dataVersion: version })));
    mock(getListingPublication).mockImplementation(reads(() => ({ ...server.publication, dataVersion: version })));
    mock(getListingArchive).mockImplementation(reads(() => server.archive));
    mock(getListingFreshness).mockImplementation(reads(() => server.freshness));
    mock(getListingRevision).mockImplementation(reads(() => ({ ...server.revision, dataVersion: version })));
    mock(getListingRevisionDecision).mockImplementation(reads(() => RETURNED));
    mock(getListingRevisionPhotos).mockImplementation(
      reads(
        (): ListingRevisionPhotos => ({
          revisionNo: 2,
          photos: server.photos,
          consent: { interior: true, exterior: false, advertisingAllowed: true },
          limit: 20,
          mayUpload: false,
          intakePaused: false,
          servingEnabled: true,
        }),
      ),
    );
    for (const read of [
      getListingTermsSources,
      getListingTakedownMarks,
      getListingEarlierListings,
      getListingHistory,
      getListingPhotographers,
      getListingRevisionPublicPreview,
      getListingPhotoImage,
    ]) {
      mock(read).mockImplementation(never);
    }
  });

  it.each(COMMANDS)("unsure_busy_nothingStoredSendAgain: $name says the server was busy, keeps what was typed and may go again", async (command) => {
    await renderPage(command.before);
    command.fill();
    command.call.mockResolvedValue(http(503, "CHANGE_IN_PROGRESS", { retryAfterSeconds: 5 }));
    await sendOnce(command);

    expect(await screen.findByText(BUSY)).toBeTruthy();
    expect(screen.queryByText(UNKNOWN)).toBeNull();
    command.kept?.();
    await waitFor(() => expect(isHeld(command.send())).toBe(false));
    fireEvent.click(command.send() as HTMLButtonElement);
    await waitFor(() => expect(command.call).toHaveBeenCalledTimes(2));
    await settle();
  });

  describe.each(LOST)("after %s", (_row, answer) => {
    it.each(COMMANDS)("unsure_lost_readAgainThenOffered: $name does not say it failed, reads the page again, keeps what was typed and then sends the version read", async (command) => {
      await renderPage(command.before);
      command.fill();
      const before = mock(getListing).mock.calls.length;
      command.call.mockImplementationOnce(answer).mockResolvedValue(http(403, "FORBIDDEN"));
      version = 8;
      await sendOnce(command);

      expect(await screen.findByText(UNKNOWN)).toBeTruthy();
      expect(mock(getListing).mock.calls.length).toBeGreaterThan(before);
      command.kept?.();
      await waitFor(() => expect(isHeld(command.send())).toBe(false));
      fireEvent.click(command.send() as HTMLButtonElement);
      await waitFor(() => expect(command.call).toHaveBeenCalledTimes(2));
      expect(JSON.stringify(command.call.mock.calls[1])).toContain("8");
      await settle();
    });
  });

  // A saved draft stays a draft: its own case is below.
  it.each(COMMANDS.filter(({ name }) => name !== "save the draft"))("unsure_lostButStored_notOfferedAgain: $name was stored; the page read again no longer offers it and says to check", async (command) => {
    await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      server = command.stored;
      version = 8;
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(command.send()).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(command.call).toHaveBeenCalledTimes(1);
  });

  it.each(COMMANDS)("unsure_lostAndUnread_heldUntilReload: $name waits while the page cannot be read, and its button to read again gives it back", async (command) => {
    const { sentence, again } = command.unread ?? { sentence: UNREAD, again: m.unsure.reload };
    const scope = () => (command.unread === undefined ? screen : region(command.unread.inside));
    await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      away = true;
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);

    expect(await screen.findByText(sentence)).toBeTruthy();
    command.kept?.();
    expect(isHeld(command.send())).toBe(true);

    away = false;
    press(scope(), again);
    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(isHeld(command.send())).toBe(false));
    command.kept?.();
    expect(screen.queryByText(sentence)).toBeNull();
    expect(command.call).toHaveBeenCalledTimes(1);
  });

  it.each(COMMANDS.filter(({ leave }) => leave !== undefined))("unsure_leftWhileUnread_nothingOpens: $name closed while the page cannot be read: its section holds the command until Reload has read it", async (command) => {
    await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      away = true;
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);
    await screen.findByText(UNREAD);

    command.leave?.press();
    expect(await screen.findByText(UNREAD)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(isHeld(command.leave?.opener() ?? null)).toBe(true);

    away = false;
    press(screen, m.unsure.reload);
    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(isHeld(command.leave?.opener() ?? null)).toBe(false));
    expect(screen.queryByText(UNREAD)).toBeNull();
    expect(command.call).toHaveBeenCalledTimes(1);
  });

  it("unsure_leftWhileUnread_storedContactShown: a contact that was stored shows after Reload, before another one may be recorded", async () => {
    const contact = named("record a contact");
    await renderPage(contact.before);
    contact.fill();
    contact.call.mockImplementationOnce(async () => {
      server = RECORDED;
      version = 8;
      away = true;
      return { ok: false, kind: "network" };
    });
    await sendOnce(contact);
    await screen.findByText(UNREAD);
    contact.leave?.press();

    away = false;
    fireEvent.click(await screen.findByRole("button", { name: m.unsure.reload }));
    expect(await screen.findByText("Called twice.")).toBeTruthy();
    expect(screen.getAllByText(UNKNOWN)).toHaveLength(1);
  });

  it("unsure_submissionLostButStored_ownChange: a submission that was stored is not read as somebody else's change", async () => {
    await renderPage(DRAFTING);
    mock(submitListingRevision).mockImplementationOnce(async () => {
      server = { ...SUBMITTED, revision: { ...DRAFT, status: "PENDING_REVIEW", submittedAt: "2026-11-21T03:00:00Z" } };
      version = 8;
      return { ok: false, kind: "network" };
    });
    press(region(r.heading), r.submit);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(button(region(r.heading), r.submit)).toBeNull());
    expect(screen.queryByText(r.changedMeanwhile)).toBeNull();
  });

  it.each(COMMANDS.filter(({ leave }) => leave !== undefined))("unsure_leftDuringReload_saysWhatWasRead: $name closed while Reload runs: once it has read, the section no longer asks for it", async (command) => {
    await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      away = true;
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);
    await screen.findByText(UNREAD);

    away = false;
    const reading = deferred();
    gate = reading.promise;
    press(screen, m.unsure.reload);
    command.leave?.press();
    expect(isHeld(command.leave?.opener() ?? null)).toBe(true);
    await act(async () => reading.resolve());
    await settle();

    expect(screen.queryByText(UNREAD)).toBeNull();
    expect(screen.getByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(isHeld(command.leave?.opener() ?? null)).toBe(false));
  });

  it.each(["pause", "urgent unpublish", "reinstate", "archive", "record a contact"])("unsure_pageGoneMeanwhile_tabStillMoves: %s waits for a read when the page goes, and links go on working", async (name) => {
    const command = named(name);
    const { leave } = await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      gate = new Promise(() => undefined);
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);
    leave();

    fireEvent.click(screen.getByRole("button", { name: "Go elsewhere" }));
    expect(await screen.findByRole("button", { name: "Elsewhere" })).toBeTruthy();
  });

  it("unsure_listingGoneMeanwhile_tabStillMoves: the listing is gone before the controls were read, and links go on working", async () => {
    const pause = named("pause");
    await renderPage(pause.before);
    pause.fill();
    pause.call.mockImplementationOnce(async () => {
      mock(getListingStops).mockImplementation(never);
      mock(getListing).mockResolvedValue(http(404, "NOT_FOUND"));
      return { ok: false, kind: "network" };
    });
    await sendOnce(pause);

    expect(await screen.findByText(m.page.notFound)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go elsewhere" }));
    expect(await screen.findByRole("button", { name: "Elsewhere" })).toBeTruthy();
  });

  it.each([
    ["pause", m.stops.answers.concurrent],
    ["urgent unpublish", m.stops.answers.concurrent],
    ["reinstate", m.stops.answers.concurrent],
    ["archive", m.archive.answers.concurrent],
  ])("unsure_listingChangedMeanwhile_saysSo: %s stays, and says that the listing changed since", async (name, sentence) => {
    const command = named(name);
    await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      version = 8;
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    expect(screen.getByText(sentence)).toBeTruthy();
    command.kept?.();
  });

  it("unsure_anotherTakedownMeanwhile_reinstateGoes: a reason typed for one takedown is not sent for another", async () => {
    const reinstate = named("reinstate");
    await renderPage(reinstate.before);
    reinstate.fill();
    reinstate.call.mockImplementationOnce(async () => {
      server = { ...TAKEN_DOWN, stops: { ...TAKEN_DOWN.stops, takedown: { ...TAKEDOWN, takenDownAt: "2026-12-02T03:00:00Z" } } };
      version = 9;
      return { ok: false, kind: "network" };
    });
    await sendOnce(reinstate);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["pause", m.stops.title],
    ["put live", m.publication.title],
  ])("unsure_archivedMeanwhile_sectionSaysIt: %s is gone with the listing archived, and its section says why", async (name, title) => {
    const command = named(name);
    await renderPage(command.before);
    command.fill();
    command.call.mockImplementationOnce(async () => {
      server = { ...ARCHIVED, stops: { ...BASE.stops, state: "ARCHIVED" }, publication: { ...BASE.publication, state: "ARCHIVED" } };
      version = 8;
      return { ok: false, kind: "network" };
    });
    await sendOnce(command);

    expect(await region(title).findByText(UNKNOWN)).toBeTruthy();
    expect(command.send()).toBeNull();
  });

  describe("a contact that was stored late", () => {
    const contact = named("record a contact");
    const lost = async () => ({ ok: false, kind: "network" });
    const contactsRead = () => mock(getListingFreshness).mock.calls.length;

    it("unsure_storedAfterTheRead_notSavedTwice: the 409 of the second press reads the contacts, and the form goes", async () => {
      await renderPage(contact.before);
      contact.fill();
      contact.call.mockImplementationOnce(lost).mockImplementationOnce(async () => {
        server = RECORDED;
        version = 8;
        return http(409, "CONCURRENT_MODIFICATION");
      });
      await sendOnce(contact);
      await screen.findByText(UNKNOWN);
      await waitFor(() => expect(isHeld(contact.send())).toBe(false));
      fireEvent.click(contact.send() as HTMLButtonElement);

      await waitFor(() => expect(contact.send()).toBeNull());
      expect(screen.getByText("Called twice.")).toBeTruthy();
      expect(screen.getByText(UNKNOWN)).toBeTruthy();
      expect(contact.call).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["with the form open", false],
      ["with the form closed and opened again", true],
    ])("unsure_versionFromAnotherSection_contactsReadFirst: %s, nothing is saved on a newer listing before its contacts were read", async (_row, reopened) => {
      await renderPage(contact.before);
      contact.fill();
      contact.call.mockImplementationOnce(lost);
      await sendOnce(contact);
      await screen.findByText(UNKNOWN);
      if (reopened) {
        contact.leave?.press();
        contact.fill();
      }

      // The contact lands now, and a copy that is refused has the page read the listing again.
      server = RECORDED;
      version = 8;
      const before = contactsRead();
      mock(copyListingRevision).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
      press(region(m.decision.heading), m.decision.copy);

      await waitFor(() => expect(contact.send()).toBeNull());
      expect(screen.getByText("Called twice.")).toBeTruthy();
      expect(contactsRead()).toBe(before + 1);
      expect(contact.call).toHaveBeenCalledTimes(1);
    });

    it("unsure_backBeforeTheAnswer_contactsReadAgain: the panel of a page shown again reads the contacts of the newer listing", async () => {
      const { show } = await renderPage(contact.before);
      contact.fill();
      const answer = deferred<unknown>();
      contact.call.mockReturnValueOnce(answer.promise);
      await sendOnce(contact);
      show("hidden");
      show("visible");
      await screen.findByRole("heading", { level: 1 });
      await settle();

      server = RECORDED;
      version = 8;
      await act(async () => answer.resolve({ ok: false, kind: "network" }));
      expect(await screen.findByText("Called twice.")).toBeTruthy();
    });

    /** A contact is sent, the person goes Back and returns, and opens the form of the new panel. */
    const sentThenBack = async () => {
      const { show } = await renderPage(contact.before);
      contact.fill();
      const answer = deferred<unknown>();
      contact.call.mockReturnValueOnce(answer.promise);
      await sendOnce(contact);
      show("hidden");
      show("visible");
      await screen.findByRole("heading", { level: 1 });
      await settle();
      return answer;
    };
    const panel = () => region(m.freshness.heading);
    const MEANWHILE = m.freshness.recordedMeanwhile;
    const shown = () => panel().queryByText("Called twice.", { selector: "p" });
    /** The form keeps what was typed, beside the contact that is there now; a refusal is no unknown outcome. */
    const formSaysIt = async () => {
      expect(await panel().findByText(MEANWHILE)).toBeTruthy();
      expect(shown()).toBeTruthy();
      contact.kept?.();
      expect(screen.queryByText(UNKNOWN)).toBeNull();
    };
    const stored = { ok: true, status: 201, replayed: false, data: { listingId: LISTING_ID, dataVersion: 8, valid: false } };
    const read = { ok: true, status: 200, replayed: false, data: RECORDED.freshness };
    /** Another section's command is refused for its data version, so the page reads the listing again. */
    const newerListing = () => {
      version = 8;
      mock(copyListingRevision).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
      press(region(m.decision.heading), m.decision.copy);
    };

    it("unsure_formOpenedAfterReturn_saysTheLateContact: the form of the new panel keeps its values and says that a contact is there", async () => {
      const answer = await sentThenBack();
      contact.fill();
      server = RECORDED;
      version = 8;
      await act(async () => answer.resolve({ ok: false, kind: "network" }));

      await formSaysIt();
      expect(contact.call).toHaveBeenCalledTimes(1);
    });

    it("unsure_storedAfterReturnAndRead_saysItAfterThe409: stored after the page was read, the refused second press brings it", async () => {
      const answer = await sentThenBack();
      contact.fill();
      await act(async () => answer.resolve({ ok: false, kind: "network" }));
      await waitFor(() => expect(isHeld(contact.send())).toBe(false));
      contact.call.mockImplementationOnce(async () => {
        server = RECORDED;
        version = 8;
        return http(409, "CONCURRENT_MODIFICATION");
      });
      fireEvent.click(contact.send() as HTMLButtonElement);

      await formSaysIt();
      expect(contact.call).toHaveBeenCalledTimes(2);
    });

    it("recorded_afterReturn_contactShown: a contact stored for a panel that is gone shows in the new one", async () => {
      const answer = await sentThenBack();
      server = RECORDED;
      version = 8;
      await act(async () => answer.resolve(stored));

      await waitFor(() => expect(shown()).toBeTruthy());
    });

    it("recorded_afterReturnFormFilled_saveWaits: a form filled before that answer saves nothing until the contacts were read", async () => {
      const answer = await sentThenBack();
      contact.fill();
      const reading = deferred<unknown>();
      server = RECORDED;
      version = 8;
      mock(getListingFreshness).mockReturnValueOnce(reading.promise);
      await act(async () => answer.resolve(stored));
      await settle();
      expect(isHeld(contact.send())).toBe(true);
      await act(async () => reading.resolve(read));

      await formSaysIt();
      await waitFor(() => expect(isHeld(contact.send())).toBe(false));
    });

    it("recorded_beforeAFreshPage_saysItAfterThe409: a page that knows of no contact reads them after a 409, and holds the save until then", async () => {
      await renderPage(contact.before);
      contact.fill();
      const reading = deferred<unknown>();
      contact.call.mockImplementationOnce(async () => {
        server = RECORDED;
        version = 8;
        mock(getListingFreshness).mockReturnValueOnce(reading.promise);
        return http(409, "CONCURRENT_MODIFICATION");
      });
      await sendOnce(contact);
      await settle();
      expect(isHeld(contact.send())).toBe(true);
      await act(async () => reading.resolve(read));

      await formSaysIt();
      expect(contact.call).toHaveBeenCalledTimes(1);
    });

    it("recorded_newerListingReadFails_saveWaits: a form beside a newer listing whose contacts could not be read saves only after 'Try again'", async () => {
      await renderPage(contact.before);
      contact.fill();
      server = RECORDED;
      mock(getListingFreshness).mockResolvedValueOnce({ ok: false, kind: "network" });
      newerListing();

      expect(await panel().findByText(m.freshness.loadFailed)).toBeTruthy();
      expect(isHeld(contact.send())).toBe(true);
      press(panel(), m.freshness.retry);
      await formSaysIt();
      expect(isHeld(contact.send())).toBe(false);
    });

    it("freshness_newerListingNoNewContact_formStays: a newer listing without a new contact changes nothing in an open form", async () => {
      await renderPage(contact.before);
      contact.fill();
      const before = contactsRead();
      newerListing();
      await waitFor(() => expect(contactsRead()).toBe(before + 1));
      await settle();

      contact.kept?.();
      expect(isHeld(contact.send())).toBe(false);
      expect(panel().queryByText(MEANWHILE)).toBeNull();
      expect(screen.queryByText(UNKNOWN)).toBeNull();
    });

    it("freshness_cancelDuringTheRead_contactsStay: a form closed while the contacts are read again keeps them on screen, also when that fails", async () => {
      await renderPage(RECORDED);
      contact.fill();
      const reading = deferred<unknown>();
      mock(getListingFreshness).mockReturnValueOnce(reading.promise).mockResolvedValueOnce({ ok: false, kind: "network" });
      const before = contactsRead();
      newerListing();
      await waitFor(() => expect(contactsRead()).toBe(before + 1));
      contact.leave?.press();
      await waitFor(() => expect(contactsRead()).toBe(before + 2));
      await settle();

      expect(shown()).toBeTruthy();
      expect(panel().getByText(m.freshness.loadFailed)).toBeTruthy();
    });

    it("freshness_rightGoneFormOpen_contactsOfOthersSaidPlainly: a person who may no longer record is told nothing about a contact they did not send", async () => {
      await renderPage(contact.before);
      contact.fill();
      server = { ...RECORDED, listing: { ...RECORDED.listing, viewerIsAssignedSale: false } };
      newerListing();
      await waitFor(() => expect(contact.send()).toBeNull());
      await settle();

      expect(screen.queryByText(UNKNOWN)).toBeNull();
      expect(panel().queryByText(MEANWHILE)).toBeNull();
    });

    it("recorded_formOpenedAgainAtOnce_saysNothing: the person's own contact, known to be stored, is no news", async () => {
      await renderPage(contact.before);
      contact.fill();
      const reading = deferred<unknown>();
      contact.call.mockImplementationOnce(async () => {
        server = RECORDED;
        version = 8;
        mock(getListingFreshness).mockReturnValueOnce(reading.promise).mockReturnValueOnce(reading.promise);
        return stored;
      });
      await sendOnce(contact);
      await settle();
      press(panel(), m.freshness.record);
      await act(async () => reading.resolve(read));
      await settle();

      expect(shown()).toBeTruthy();
      expect(contact.send()).not.toBeNull();
      expect(panel().queryByText(MEANWHILE)).toBeNull();
    });

    it("unsure_workingElsewhere_focusStays: a contact found late leaves the focus where the person types", async () => {
      await renderPage(contact.before);
      contact.fill();
      contact.call.mockImplementationOnce(lost);
      await sendOnce(contact);
      await screen.findByText(UNKNOWN);
      contact.leave?.press();
      const elsewhere = screen.getByRole("button", { name: "Go elsewhere" });
      elsewhere.focus();
      server = RECORDED;
      version = 8;
      mock(copyListingRevision).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
      press(region(m.decision.heading), m.decision.copy);

      expect(await screen.findByText("Called twice.")).toBeTruthy();
      expect(await screen.findByText(UNKNOWN)).toBeTruthy();
      runPendingEffects();
      expect(document.activeElement).toBe(elsewhere);
    });

    it("unsure_mayNoLongerRecord_panelSaysWhy: the form goes with the right to record", async () => {
      await renderPage(contact.before);
      contact.fill();
      contact.call.mockImplementationOnce(async () => {
        server = { ...BASE, listing: { ...BASE.listing, viewerIsAssignedSale: false } };
        return { ok: false, kind: "network" };
      });
      await sendOnce(contact);

      expect(await region(m.freshness.heading).findByText(UNKNOWN)).toBeTruthy();
      expect(contact.send()).toBeNull();
      await waitFor(() => expect(document.activeElement?.textContent).toBe(UNKNOWN));
    });
  });

  it("unsure_newerListingContactsNotRead_typedStays: after a lost contact, a read for a newer listing that fails holds the save, keeps what is typed and offers to try again", async () => {
    const contact = named("record a contact");
    await renderPage(contact.before);
    contact.fill();
    contact.call.mockResolvedValueOnce({ ok: false, kind: "network" });
    await sendOnce(contact);
    await screen.findByText(UNKNOWN);
    version = 8;
    mock(getListingFreshness).mockResolvedValueOnce({ ok: false, kind: "network" });
    mock(copyListingRevision).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
    press(region(m.decision.heading), m.decision.copy);

    const panel = () => region(m.freshness.heading);
    expect(await panel().findByText(m.freshness.loadFailed)).toBeTruthy();
    contact.kept?.();
    expect(isHeld(contact.send())).toBe(true);
    press(panel(), m.freshness.retry);
    await waitFor(() => expect(isHeld(contact.send())).toBe(false));
    expect(panel().queryByText(m.freshness.loadFailed)).toBeNull();
    contact.kept?.();
  });

  it("unsure_removalLost_photosReadAgain: a photo removal nobody knows about says so, and the list read again shows whether the photo is there", async () => {
    await renderPage({ ...DRAFTING, photos: [PHOTO] });
    mock(removeListingPhoto).mockImplementationOnce(async () => {
      server = DRAFTING;
      return { ok: false, kind: "network" };
    });
    fireEvent.click(await screen.findByRole("button", { name: "Remove photo 1" }));

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove photo 1" })).toBeNull());
  });

  it("unsure_arrangementLost_keptAndSentAgain: an arrangement nobody knows about reads the list again, keeps the chosen cover and may go again", async () => {
    await renderPage({ ...DRAFTING, photos: [PHOTO] });
    press(region(m.photos.heading), m.photos.arrangement.title);
    const cover = () => region(m.photos.heading).getByRole("radio") as HTMLInputElement;
    fireEvent.click(cover());
    mock(arrangeListingPhotos).mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce(http(503, "CHANGE_IN_PROGRESS"));
    const before = mock(getListingRevisionPhotos).mock.calls.length;
    press(region(m.photos.heading), m.photos.arrangement.save);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(mock(getListingRevisionPhotos).mock.calls.length).toBe(before + 1));
    expect(cover().checked).toBe(true);
    press(region(m.photos.heading), m.photos.arrangement.save);
    expect(await screen.findByText(BUSY)).toBeTruthy();
    expect(mock(getListingRevisionPhotos).mock.calls.length).toBe(before + 1);
  });

  it("unsure_saveLostButStored_savedTextShown: a save that was stored shows the stored text, ready for the next save, and nothing typed is lost", async () => {
    await renderPage(DRAFTING);
    fireEvent.change(titleField(), { target: { value: "A room near the school" } });
    mock(saveListingRevisionContent).mockImplementationOnce(async () => {
      server = { ...DRAFTING, revision: { ...DRAFT, title: "A room near the school" } };
      version = 8;
      return { ok: false, kind: "network" };
    });
    press(region(r.heading), r.saveDraft);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(isHeld(button(region(r.heading), r.saveDraft))).toBe(false));
    expect(titleField().value).toBe("A room near the school");
    // It is the person's own save: nobody changed the revision, and nothing typed was replaced.
    expect(screen.queryByText(r.changedMeanwhile)).toBeNull();
  });

  it("unsure_saveStoredLate_saysThatTypedWasReplaced: a lost save that lands after the read replaces later typing, and the page says so", async () => {
    await renderPage(DRAFTING);
    fireEvent.change(titleField(), { target: { value: "First" } });
    mock(saveListingRevisionContent).mockResolvedValueOnce({ ok: false, kind: "network" });
    press(region(r.heading), r.saveDraft);
    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(isHeld(button(region(r.heading), r.saveDraft))).toBe(false));
    fireEvent.change(titleField(), { target: { value: "Second" } });

    server = { ...DRAFTING, revision: { ...DRAFT, title: "First" } };
    version = 8;
    const contact = named("record a contact");
    contact.fill();
    contact.call.mockResolvedValueOnce({ ok: true, status: 201, replayed: false, data: { listingId: LISTING_ID, dataVersion: 9, valid: false } });
    await sendOnce(contact);

    await waitFor(() => expect(titleField().value).toBe("First"));
    expect(screen.getByText(r.changedMeanwhile)).toBeTruthy();
  });

  it("unsure_draftChangedMeanwhile_saysSo: when the draft read again is another one, the page shows it and says that what was typed was replaced", async () => {
    await renderPage(DRAFTING);
    fireEvent.change(titleField(), { target: { value: "Mine" } });
    mock(saveListingRevisionContent).mockImplementationOnce(async () => {
      server = { ...DRAFTING, revision: { ...DRAFT, title: "Someone else's" } };
      version = 8;
      return { ok: false, kind: "network" };
    });
    press(region(r.heading), r.saveDraft);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    expect(await screen.findByText(r.changedMeanwhile)).toBeTruthy();
    expect(titleField().value).toBe("Someone else's");
  });

  it.each([
    ["signed out", { ok: false, kind: "signed-out" }],
    ["session unavailable", { ok: false, kind: "unavailable" }],
  ])("unsure_sessionAnswer_nothingClaimed: after %s nothing was sent, so the page claims nothing and keeps what was typed", async (_row, answer) => {
    const pause = COMMANDS[0] as Command;
    await renderPage(pause.before);
    pause.fill();
    pause.call.mockResolvedValueOnce(answer);
    await sendOnce(pause);

    for (const text of [UNKNOWN, UNREAD, BUSY]) expect(screen.queryByText(text)).toBeNull();
    pause.kept?.();
  });
});
