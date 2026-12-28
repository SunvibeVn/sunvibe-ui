import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

import type { ListingArchive, ListingStateChange } from "../types";

// The edges only: the archive read and the command, so no request leaves the test.
vi.mock("../services/archive-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/archive-api")>()),
  getListingArchive: vi.fn(),
  archiveListing: vi.fn(),
}));

import { archiveListing, getListingArchive } from "../services/archive-api";

import { ListingArchiveSection } from "./listing-archive-section";
import { renderInPage } from "./page-reload.test-support";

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

const a = en.ListingPublish.archive;
const LISTING_ID = "01JG000000000000000000000L";
/** The labels the E2E tests find the header's state by (E06S8-D14). */
const STATE_LABELS = ["Unpublished", "Published", "Paused", "Urgently unpublished", "Archived"];

const UNARCHIVED: ListingArchive = {
  archived: false,
  reasonGroup: null,
  note: null,
  archivedAt: null,
  bySystem: null,
  stateBefore: null,
  viewerMayArchive: true,
};
/** Archived by its Sale at 10:12 Vietnam time. */
const BY_PERSON: ListingArchive = {
  archived: true,
  reasonGroup: "CREATED_IN_ERROR",
  note: "Nhập hai lần.",
  archivedAt: "2026-11-30T03:12:00Z",
  bySystem: false,
  stateBefore: "URGENTLY_UNPUBLISHED",
  viewerMayArchive: false,
};

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<never> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });
const ARCHIVED = ok<ListingStateChange>({ listingId: LISTING_ID, state: "ARCHIVED", dataVersion: 8, wentLiveRevisionNo: null });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

type Props = { refresh: number; dataVersion: number; listingRereading: boolean };

function element(props: Props, onListingChanged: () => void) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ListingArchiveSection
        listingId={LISTING_ID}
        dataVersion={props.dataVersion}
        listingRereading={props.listingRereading}
        refresh={props.refresh}
        onListingChanged={onListingChanged}
        onUnknown={async () => true}
      />
    </NextIntlClientProvider>
  );
}

function renderSection(props: Partial<Props> = {}) {
  const onListingChanged = vi.fn<() => void>();
  const all: Props = { refresh: 0, dataVersion: 7, listingRereading: false, ...props };
  const view = render(element(all, onListingChanged));
  return { ...view, onListingChanged, rerenderWith: (next: Partial<Props>) => view.rerender(element({ ...all, ...next }, onListingChanged)) };
}

const region = () => screen.getByRole("region", { name: a.title });
const openButton = () => within(region()).getByRole("button", { name: a.open }) as HTMLButtonElement;
const bareLabels = () => Array.from(region().querySelectorAll("*")).filter((node) => STATE_LABELS.includes((node.textContent ?? "").trim()));

describe("ListingArchiveSection (listing-publish US-9 AC-2, AC-3, spec section 6, E06S9-D12, D14, SU-4)", () => {
  beforeEach(() => {
    vi.mocked(getListingArchive).mockReset();
    vi.mocked(archiveListing).mockReset();
  });

  it("listingArchiveSection_states_loadingErrorRetryNone: its own heading, loading, the error with Try again reading again, and nothing for the one 404 or a session answer", async () => {
    const first = deferred<ApiResult<ListingArchive>>();
    vi.mocked(getListingArchive).mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok(UNARCHIVED));
    const view = renderSection();

    expect(within(region()).getByRole("heading", { level: 2, name: a.title })).toBeTruthy();
    expect(within(region()).getByRole("status").textContent).toBe(a.loading);
    first.resolve(http(500, "INTERNAL_ERROR"));
    expect(await within(region()).findByText(a.loadError)).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: a.retry }));
    expect(await within(region()).findByRole("button", { name: a.open })).toBeTruthy();
    expect(getListingArchive).toHaveBeenCalledTimes(2);
    expect(getListingArchive).toHaveBeenCalledWith(LISTING_ID);
    view.unmount();

    for (const answer of [http(404, "NOT_FOUND"), { ok: false, kind: "signed-out" }] as ApiResult<ListingArchive>[]) {
      vi.mocked(getListingArchive).mockResolvedValueOnce(answer);
      const { container, unmount } = renderSection();
      await waitFor(() => expect(container.textContent).toBe(""));
      unmount();
    }
  });

  it("listingArchiveSection_archivedByPerson_sentencesGroupAndNoteAsText: a person's archive says it is archived, when, why and the note exactly as typed, with no button", async () => {
    const note = "<b>x</b> https://example.test\nNhập hai lần.";
    vi.mocked(getListingArchive).mockResolvedValueOnce(ok({ ...BY_PERSON, note }));
    renderSection();

    expect(await within(region()).findByText(a.archived)).toBeTruthy();
    expect(within(region()).getByText(/^Archived on Nov 30, 2026, 10:12\sAM\.$/)).toBeTruthy();
    expect(within(region()).getByText(a.groups.CREATED_IN_ERROR)).toBeTruthy();
    expect(region().querySelector("b")).toBeNull();
    expect(region().querySelector("a")).toBeNull();
    expect(within(region()).getByText((_, node) => node?.tagName === "DD" && node.textContent === note)).toBeTruthy();
    expect(within(region()).queryAllByRole("button")).toEqual([]);
    expect(bareLabels()).toEqual([]);
  });

  it("listingArchiveSection_archivedBySystem_endAndStoredTime: the system's archive says the agreement ended and when it was stored; before it is stored, the first sentence alone; with no group, 'This listing is archived.' alone", async () => {
    vi.mocked(getListingArchive).mockResolvedValueOnce(
      ok({ ...BY_PERSON, reasonGroup: "AGREEMENT_ENDED", note: null, archivedAt: "2026-11-30T04:00:00Z", bySystem: true, stateBefore: "PUBLISHED" }),
    );
    let view = renderSection();
    expect(await within(region()).findByText(a.bySystem)).toBeTruthy();
    expect(within(region()).getByText(/^Stored as archived on Nov 30, 2026, 11:00\sAM\.$/)).toBeTruthy();
    expect(within(region()).queryByText(a.archived)).toBeNull();
    view.unmount();

    vi.mocked(getListingArchive).mockResolvedValueOnce(ok({ ...BY_PERSON, reasonGroup: "AGREEMENT_ENDED", note: null, archivedAt: null, bySystem: true, stateBefore: null }));
    view = renderSection();
    expect(await within(region()).findByText(a.bySystem)).toBeTruthy();
    expect(within(region()).queryByText(/Stored as archived/)).toBeNull();
    view.unmount();

    vi.mocked(getListingArchive).mockResolvedValueOnce(ok({ ...UNARCHIVED, archived: true, viewerMayArchive: false }));
    renderSection();
    expect(await within(region()).findByText(a.archived)).toBeTruthy();
    expect(region().querySelectorAll("p").length).toBe(1);
  });

  it("listingArchiveSection_unarchived_buttonOnlyWithTheHint: the archive is offered only with the read's hint; without it nothing is shown", async () => {
    vi.mocked(getListingArchive).mockResolvedValueOnce(ok(UNARCHIVED));
    const view = renderSection();
    expect(await within(region()).findByRole("button", { name: a.open })).toBeTruthy();
    view.unmount();

    vi.mocked(getListingArchive).mockResolvedValueOnce(ok({ ...UNARCHIVED, viewerMayArchive: false }));
    const { container } = renderSection();
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("listingArchiveSection_heldWhileTheListingRereads: the button waits while the page reads the listing again, since its data version may be old", async () => {
    vi.mocked(getListingArchive).mockResolvedValue(ok(UNARCHIVED));
    const { rerenderWith } = renderSection({ listingRereading: true });
    expect((await within(region()).findByRole("button", { name: a.open }) as HTMLButtonElement).disabled).toBe(true);
    rerenderWith({ listingRereading: false });
    expect(openButton().disabled).toBe(false);
  });

  it("listingArchiveSection_done_closesRereadsWithoutLoading: after the dialog's 200 the dialog closes and the page reads again; the section reads again on the next refresh without showing its loading text", async () => {
    const reread = deferred<ApiResult<ListingArchive>>();
    vi.mocked(getListingArchive).mockResolvedValueOnce(ok(UNARCHIVED)).mockReturnValueOnce(reread.promise);
    vi.mocked(archiveListing).mockResolvedValueOnce(ARCHIVED);
    const { onListingChanged, rerenderWith } = renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: a.groups.OTHER }));
    fireEvent.click(within(dialog).getByRole("button", { name: a.dialog.submit }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(archiveListing).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "OTHER", note: null });
    expect(onListingChanged).toHaveBeenCalledTimes(1);

    rerenderWith({ refresh: 1, dataVersion: 8 });
    await waitFor(() => expect(getListingArchive).toHaveBeenCalledTimes(2));
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(within(region()).getByRole("button", { name: a.open })).toBeTruthy();
    reread.resolve(ok({ ...BY_PERSON, reasonGroup: "OTHER", note: null }));
    expect(await within(region()).findByText(a.archived)).toBeTruthy();
    expect(within(region()).queryByRole("button", { name: a.open })).toBeNull();
  });

  it("listingArchiveSection_closingRefusal_sentenceAndReread: a 409 LISTING_ARCHIVED closes the dialog, says so in the section and the page reads again", async () => {
    vi.mocked(getListingArchive).mockResolvedValueOnce(ok(UNARCHIVED)).mockReturnValue(new Promise(() => undefined));
    vi.mocked(archiveListing).mockResolvedValueOnce(http(409, "LISTING_ARCHIVED"));
    const { onListingChanged, rerenderWith } = renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: a.groups.UNIT_LET }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: a.dialog.submit }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(region()).getByText(a.answers.archived)).toBeTruthy();
    expect(onListingChanged).toHaveBeenCalledTimes(1);
    // The page's re-read reads the section again and keeps the answer it asked for.
    rerenderWith({ refresh: 1 });
    await waitFor(() => expect(getListingArchive).toHaveBeenCalledTimes(2));
    expect(within(region()).getByText(a.answers.archived)).toBeTruthy();
  });

  it("listingArchiveSection_rereadNotAskedFor_sentenceGoesAndAnOlderReadIsDropped: a re-read the section did not ask for takes the refusal's sentence away, and the answer of a read that a later one replaced is not shown", async () => {
    const older = deferred<ApiResult<ListingArchive>>();
    vi.mocked(getListingArchive)
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(ok(BY_PERSON));
    vi.mocked(archiveListing).mockResolvedValueOnce(http(409, "LISTING_ARCHIVED"));
    const { rerenderWith } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: a.groups.UNIT_LET }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: a.dialog.submit }));
    expect(await within(region()).findByText(a.answers.archived)).toBeTruthy();

    rerenderWith({ refresh: 1 });
    await waitFor(() => expect(openButton().disabled).toBe(false));
    expect(within(region()).getByText(a.answers.archived)).toBeTruthy();
    rerenderWith({ refresh: 2 });
    await waitFor(() => expect(within(region()).queryByText(a.answers.archived)).toBeNull());

    rerenderWith({ refresh: 3 });
    rerenderWith({ refresh: 4 });
    expect(await within(region()).findByText(BY_PERSON.note as string)).toBeTruthy();
    older.resolve(ok(UNARCHIVED));
    await older.promise;
    runPendingEffects();
    expect(within(region()).getByText(BY_PERSON.note as string)).toBeTruthy();
    expect(getListingArchive).toHaveBeenCalledTimes(5);
  });

  it("listingArchiveSection_rereadFailsOrFindsNothing_shownKeptDialogGoes: a failed re-read keeps the button and the open dialog; the one 404 takes both away, and the dialog does not come back with a later read", async () => {
    vi.mocked(getListingArchive)
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockResolvedValueOnce(http(500, "INTERNAL_ERROR"))
      .mockResolvedValueOnce(http(404, "NOT_FOUND"))
      .mockResolvedValueOnce(ok(UNARCHIVED));
    const { rerenderWith } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));

    rerenderWith({ refresh: 1 });
    await waitFor(() => expect(getListingArchive).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(openButton().disabled).toBe(false));
    expect(within(region()).queryByText(a.loadError)).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();

    rerenderWith({ refresh: 2 });
    await waitFor(() => expect(screen.queryByRole("region", { name: a.title })).toBeNull());
    rerenderWith({ refresh: 3 });
    expect(await screen.findByRole("button", { name: a.open })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("listingArchiveSection_refusal_focusedAndAloneWithoutTheHint: a refusal's sentence takes the focus and stays alone in the section when its own re-read no longer offers the archive; the next re-read, which it did not ask for, leaves nothing", async () => {
    vi.mocked(getListingArchive).mockResolvedValueOnce(ok(UNARCHIVED)).mockResolvedValue(ok({ ...UNARCHIVED, viewerMayArchive: false }));
    vi.mocked(archiveListing).mockResolvedValueOnce(http(403, "FORBIDDEN"));
    const { rerenderWith } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: a.groups.UNIT_LET }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: a.dialog.submit }));

    const sentence = await within(region()).findByText(a.answers.forbidden);
    await waitFor(() => expect(document.activeElement !== document.body && document.activeElement?.contains(sentence)).toBe(true));

    rerenderWith({ refresh: 1 });
    await waitFor(() => expect(within(region()).queryByRole("button")).toBeNull());
    expect(within(region()).getByText(a.answers.forbidden)).toBeTruthy();
    rerenderWith({ refresh: 2 });
    await waitFor(() => expect(screen.queryByRole("region", { name: a.title })).toBeNull());
  });

  it("listingArchiveSection_answerAsAReloadIsDrawn_sentenceStays: the archive is refused right after a re-read of the page is drawn, and the sentence is still there when the section's own re-read has answered (SV-471)", async () => {
    const own = deferred<ApiResult<ListingArchive>>();
    vi.mocked(getListingArchive)
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockReturnValueOnce(own.promise);
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(archiveListing).mockReturnValueOnce(answer.promise);
    const page = renderInPage((refresh, onListingChanged) => element({ refresh, dataVersion: 7, listingRereading: false }, onListingChanged));
    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: a.groups.UNIT_LET }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: a.dialog.submit }));
    await waitFor(() => expect(archiveListing).toHaveBeenCalledTimes(1));

    try {
      page.answerAsAReloadIsDrawn(() => answer.resolve(http(409, "LISTING_ARCHIVED")));
      await vi.waitFor(() => expect(getListingArchive).toHaveBeenCalledTimes(3));
      await vi.waitFor(() => within(region()).getByText(a.answers.archived));
      own.resolve(ok(BY_PERSON));
      await vi.waitFor(() => within(region()).getByText(BY_PERSON.note as string));
      expect(within(region()).queryByText(a.answers.archived)).not.toBeNull();
      expect(page.onListingChanged).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("listingArchiveSection_answerWhileAnotherReadRuns_sentenceStays: a re-read is running when the archive is refused, and its answer, before the page draws the section's own re-read, leaves the sentence; a later re-read takes it away (SV-471)", async () => {
    const running = deferred<ApiResult<ListingArchive>>();
    vi.mocked(getListingArchive)
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockReturnValueOnce(running.promise)
      .mockResolvedValueOnce(ok(UNARCHIVED))
      .mockResolvedValueOnce(ok(UNARCHIVED));
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(archiveListing).mockReturnValueOnce(answer.promise);
    const { onListingChanged, rerenderWith } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: a.groups.UNIT_LET }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: a.dialog.submit }));
    await waitFor(() => expect(archiveListing).toHaveBeenCalledTimes(1));
    rerenderWith({ refresh: 1 });
    await waitFor(() => expect(getListingArchive).toHaveBeenCalledTimes(2));

    answer.resolve(http(409, "LISTING_ARCHIVED"));
    const sentence = await within(region()).findByText(a.answers.archived);
    expect(onListingChanged).toHaveBeenCalledTimes(1);
    running.resolve(ok(UNARCHIVED));
    await waitFor(() => expect(openButton().disabled).toBe(false));
    expect(within(region()).queryByText(a.answers.archived)).not.toBeNull();
    runPendingEffects();
    expect(document.activeElement !== document.body && document.activeElement?.contains(sentence)).toBe(true);

    // The section's own re-read keeps it too; the next one, which it did not ask for, does not.
    rerenderWith({ refresh: 2 });
    await waitFor(() => expect(openButton().disabled).toBe(false));
    expect(within(region()).queryByText(a.answers.archived)).not.toBeNull();
    rerenderWith({ refresh: 3 });
    await waitFor(() => expect(within(region()).queryByText(a.answers.archived)).toBeNull());
  });

  it("listingArchiveSection_concurrent_dialogStaysAndRereads: a 409 CONCURRENT_MODIFICATION keeps the dialog open with its values and the page reads again", async () => {
    vi.mocked(getListingArchive).mockResolvedValueOnce(ok(UNARCHIVED)).mockReturnValue(new Promise(() => undefined));
    vi.mocked(archiveListing).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
    const { onListingChanged } = renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: a.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: a.groups.UNIT_LET }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: a.dialog.submit }));

    await waitFor(() => expect(onListingChanged).toHaveBeenCalledTimes(1));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert").textContent).toBe(a.answers.concurrent);
    expect((within(dialog).getByRole("radio", { name: a.groups.UNIT_LET }) as HTMLInputElement).checked).toBe(true);
  });
});
