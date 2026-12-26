import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";
import { runPendingEffects } from "@/lib/pending-effects.test-support";

import type { ListingStateChange, ListingStops } from "../types";

// The edges only: the controls read and the four commands, so no request leaves the test.
vi.mock("../services/stop-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/stop-api")>()),
  getListingStops: vi.fn(),
  pauseListing: vi.fn(),
  resumeListing: vi.fn(),
  takeDownListing: vi.fn(),
  reinstateListing: vi.fn(),
}));

import { getListingStops, pauseListing, reinstateListing, resumeListing, takeDownListing } from "../services/stop-api";

import { ListingStopSection } from "./listing-stop-section";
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

const s = en.ListingPublish.stops;
const LISTING_ID = "01JG000000000000000000000L";
/** The labels the E2E tests find the header's state by (E06S8-D14). */
const STATE_LABELS = ["Unpublished", "Published", "Paused", "Urgently unpublished", "Archived"];

/** A Published listing, revision 1 live, read by its assigned Sale. */
const PUBLISHED: ListingStops = {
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
};
/** Paused at 09:00 Vietnam time for a content edit. */
const PAUSE = { reasonGroup: "CONTENT_EDIT", note: "Đổi ảnh phòng.", pausedAt: "2026-11-29T02:00:00Z" } as const;
const PAUSED: ListingStops = { ...PUBLISHED, state: "PAUSED", pause: PAUSE, viewerMayPause: false, viewerMayResume: true };
/** Urgently unpublished at 10:00 from Paused, its pause kept. */
const TAKEDOWN = { reasonGroup: "COMPLAINT", note: "Khách báo sai giá.", takenDownAt: "2026-11-29T03:00:00Z", stateBefore: "PAUSED" } as const;
const TAKEN_DOWN: ListingStops = {
  ...PUBLISHED,
  state: "URGENTLY_UNPUBLISHED",
  pause: PAUSE,
  takedown: TAKEDOWN,
  viewerMayPause: false,
  viewerMayTakeDown: false,
  viewerMayReinstate: true,
};

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<never> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });
const changed = (state: ListingStateChange["state"], dataVersion: number, wentLiveRevisionNo: number | null = null) =>
  ok<ListingStateChange>({ listingId: LISTING_ID, state, dataVersion, wentLiveRevisionNo });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function element(refresh: number, onListingChanged: () => void) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ListingStopSection listingId={LISTING_ID} refresh={refresh} onListingChanged={onListingChanged} />
    </NextIntlClientProvider>
  );
}

function renderSection(refresh = 0) {
  const onListingChanged = vi.fn<() => void>();
  const view = render(element(refresh, onListingChanged));
  return { ...view, onListingChanged, rerenderWith: (next: number) => view.rerender(element(next, onListingChanged)) };
}

const region = () => screen.getByRole("region", { name: s.title });
const buttons = () => within(region()).queryAllByRole("button").map((button) => button.textContent);
/** Every element of the section whose whole text is a state label: there must be none (E06S8-D14). */
const bareLabels = () => Array.from(region().querySelectorAll("*")).filter((node) => STATE_LABELS.includes((node.textContent ?? "").trim()));

describe("ListingStopSection (listing-publish US-8, spec section 6, E06S8-D10, D14, SU-1, SU-3)", () => {
  beforeEach(() => {
    for (const call of [getListingStops, pauseListing, resumeListing, takeDownListing, reinstateListing]) vi.mocked(call).mockReset();
  });

  it("listingStopSection_states_loadingErrorRetryNoneArchived: its own heading, loading, the error with Try again reading again, nothing for the one 404 or a session answer, and the archived sentence", async () => {
    const first = deferred<ApiResult<ListingStops>>();
    vi.mocked(getListingStops).mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok(PUBLISHED));
    const view = renderSection();

    expect(within(region()).getByRole("heading", { level: 2, name: s.title })).toBeTruthy();
    expect(within(region()).getByRole("status").textContent).toBe(s.loading);
    first.resolve(http(500, "INTERNAL_ERROR"));
    expect(await within(region()).findByText(s.loadError)).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: s.retry }));
    expect(await within(region()).findByText(s.states.PUBLISHED)).toBeTruthy();
    expect(getListingStops).toHaveBeenCalledTimes(2);
    expect(getListingStops).toHaveBeenCalledWith(LISTING_ID);
    view.unmount();

    for (const answer of [http(404, "NOT_FOUND"), { ok: false, kind: "signed-out" }] as ApiResult<ListingStops>[]) {
      vi.mocked(getListingStops).mockResolvedValueOnce(answer);
      const { container, unmount } = renderSection();
      await waitFor(() => expect(container.textContent).toBe(""));
      unmount();
    }

    vi.mocked(getListingStops).mockResolvedValueOnce(ok({ ...PUBLISHED, state: "ARCHIVED" }));
    renderSection();
    expect(await within(region()).findByText(s.archived)).toBeTruthy();
    expect(buttons()).toEqual([]);
  });

  it("listingStopSection_eachState_sentencesAndOnlyAllowedButtons: Unpublished, Published and Paused read their sentences, the note as text, and only the buttons the read's hints allow", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok({ ...PUBLISHED, state: "UNPUBLISHED", liveRevisionNo: null, viewerMayPause: false }));
    let view = renderSection();
    expect(await within(region()).findByText(s.states.UNPUBLISHED)).toBeTruthy();
    expect(buttons()).toEqual([s.actions.takeDown]);
    view.unmount();

    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PUBLISHED));
    view = renderSection();
    expect(await within(region()).findByText(s.states.PUBLISHED)).toBeTruthy();
    expect(buttons()).toEqual([s.actions.pause, s.actions.takeDown]);
    view.unmount();

    vi.mocked(getListingStops).mockResolvedValueOnce(ok({ ...PUBLISHED, viewerMayPause: false, viewerMayTakeDown: false }));
    view = renderSection();
    expect(await within(region()).findByText(s.states.PUBLISHED)).toBeTruthy();
    expect(buttons()).toEqual([]);
    view.unmount();

    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PAUSED));
    renderSection();
    expect(await within(region()).findByText(/^Paused since Nov 29, 2026, 9:00\sAM: Content or photos are being changed\.$/)).toBeTruthy();
    expect(within(region()).getByText("Đổi ảnh phòng.")).toBeTruthy();
    expect(buttons()).toEqual([s.actions.resume, s.actions.takeDown]);
    expect(within(region()).queryByText(s.states.PUBLISHED)).toBeNull();
  });

  it("listingStopSection_urgentlyUnpublished_bothRecordsReturnAndReinstate: the takedown, the pause it keeps and the return sentence; 'Reinstate' only with the hint, else the reasons not to", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(TAKEN_DOWN));
    const view = renderSection();
    expect(await within(region()).findByText(/^Urgently unpublished since Nov 29, 2026, 10:00\sAM: Complaint\.$/)).toBeTruthy();
    expect(within(region()).getByText("Khách báo sai giá.")).toBeTruthy();
    expect(within(region()).getByText(/^Paused since Nov 29, 2026, 9:00\sAM: Content or photos are being changed\.$/)).toBeTruthy();
    expect(within(region()).getByText("Đổi ảnh phòng.")).toBeTruthy();
    expect(within(region()).getByText(s.returnTo.PAUSED)).toBeTruthy();
    expect(buttons()).toEqual([s.actions.reinstate]);
    expect(within(region()).queryByText(s.notEligible)).toBeNull();
    view.unmount();

    vi.mocked(getListingStops).mockResolvedValueOnce(
      ok({ ...TAKEN_DOWN, pause: null, takedown: { ...TAKEDOWN, stateBefore: "PUBLISHED" }, viewerMayReinstate: false, reinstateNotEligibleReasons: ["NOT_A_REVIEWER", "AUTHOR", "ASSIGNED_SALE"] }),
    );
    renderSection();
    expect(await within(region()).findByText(s.notEligible)).toBeTruthy();
    expect(within(region()).getByText(s.returnTo.PUBLISHED)).toBeTruthy();
    expect(within(region()).queryByText(/^Paused since/)).toBeNull();
    const reasons = within(region()).getByText(s.notEligible).parentElement as HTMLElement;
    expect(within(reasons).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      s.notEligibleReasons.NOT_A_REVIEWER,
      s.notEligibleReasons.AUTHOR,
      s.notEligibleReasons.ASSIGNED_SALE,
    ]);
    expect(buttons()).toEqual([]);
  });

  it("listingStopSection_resume_confirmSendOnceThenReread: 'Resume' asks first; 'Keep it paused' goes back; the confirmed resume sends once with the data version, is held while it runs, and after a 200 the page reads again and the revision put live is named", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PAUSED)).mockReturnValue(new Promise(() => undefined));
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(resumeListing).mockReturnValueOnce(answer.promise);
    const { onListingChanged, rerenderWith } = renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.resume }));
    expect(within(region()).getByText(s.resumeConfirm)).toBeTruthy();
    fireEvent.click(within(region()).getByRole("button", { name: s.actions.keepPaused }));
    expect(within(region()).queryByText(s.resumeConfirm)).toBeNull();
    expect(resumeListing).not.toHaveBeenCalled();

    fireEvent.click(within(region()).getByRole("button", { name: s.actions.resume }));
    const confirm = within(region()).getByRole("button", { name: s.actions.resume }) as HTMLButtonElement;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm.disabled).toBe(true));
    expect(resumeListing).toHaveBeenCalledTimes(1);
    expect(resumeListing).toHaveBeenCalledWith(LISTING_ID, 7);

    answer.resolve(changed("PUBLISHED", 8, 2));
    await waitFor(() => expect(onListingChanged).toHaveBeenCalledTimes(1));
    expect(await within(region()).findByText(s.answers.resumed)).toBeTruthy();
    expect(within(region()).getByText("Revision 2 is live.")).toBeTruthy();

    // The page's re-read reads the section again and keeps the answer it asked for.
    rerenderWith(1);
    await waitFor(() => expect(getListingStops).toHaveBeenCalledTimes(2));
    expect(within(region()).getByText(s.answers.resumed)).toBeTruthy();
  });

  it("listingStopSection_rereadNotAskedFor_answerGoesAndAnOlderReadIsDropped: a re-read the section did not ask for takes the command's answer away, and the answer of a read that a later one replaced is not shown", async () => {
    const older = deferred<ApiResult<ListingStops>>();
    vi.mocked(getListingStops)
      .mockResolvedValueOnce(ok(PAUSED))
      .mockResolvedValueOnce(ok(PUBLISHED))
      .mockResolvedValueOnce(ok(PUBLISHED))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(ok(PAUSED));
    vi.mocked(resumeListing).mockResolvedValueOnce(changed("PUBLISHED", 8));
    const { rerenderWith } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.resume }));
    fireEvent.click(within(region()).getByRole("button", { name: s.actions.resume }));
    expect(await within(region()).findByText(s.answers.resumed)).toBeTruthy();

    rerenderWith(1);
    expect(await within(region()).findByText(s.states.PUBLISHED)).toBeTruthy();
    expect(within(region()).getByText(s.answers.resumed)).toBeTruthy();
    rerenderWith(2);
    await waitFor(() => expect(within(region()).queryByText(s.answers.resumed)).toBeNull());

    rerenderWith(3);
    rerenderWith(4);
    expect(await within(region()).findByText(/^Paused since/)).toBeTruthy();
    older.resolve(ok(PUBLISHED));
    await older.promise;
    runPendingEffects();
    expect(within(region()).getByText(/^Paused since/)).toBeTruthy();
    expect(getListingStops).toHaveBeenCalledTimes(5);
  });

  it("listingStopSection_rereadFailsOrFindsNothing_shownKeptDialogGoes: a failed re-read keeps what is shown and the open dialog; the one 404 takes both away, and the dialog does not come back with a later read", async () => {
    vi.mocked(getListingStops)
      .mockResolvedValueOnce(ok(PUBLISHED))
      .mockResolvedValueOnce(http(500, "INTERNAL_ERROR"))
      .mockResolvedValueOnce(http(404, "NOT_FOUND"))
      .mockResolvedValueOnce(ok(PUBLISHED));
    const { rerenderWith } = renderSection();
    const takeDown = () => within(region()).getByRole("button", { name: s.actions.takeDown }) as HTMLButtonElement;
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.pause }));

    rerenderWith(1);
    await waitFor(() => expect(getListingStops).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(takeDown().disabled).toBe(false));
    expect(within(region()).getByText(s.states.PUBLISHED)).toBeTruthy();
    expect(within(region()).queryByText(s.loadError)).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();

    rerenderWith(2);
    await waitFor(() => expect(screen.queryByRole("region", { name: s.title })).toBeNull());
    rerenderWith(3);
    expect(await screen.findByText(s.states.PUBLISHED)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("listingStopSection_refusal_focusedUntilAnArchivedReadReplacesIt: a refusal's sentence takes the focus; when the section's own re-read says archived, only the archived sentence shows", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PAUSED)).mockResolvedValueOnce(ok({ ...PUBLISHED, state: "ARCHIVED" }));
    vi.mocked(resumeListing).mockResolvedValueOnce(http(409, "LISTING_STATE_CONFLICT"));
    const { rerenderWith } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.resume }));
    fireEvent.click(within(region()).getByRole("button", { name: s.actions.resume }));

    const sentence = await within(region()).findByText(s.answers.stateConflict);
    await waitFor(() => expect(document.activeElement !== document.body && document.activeElement?.contains(sentence)).toBe(true));

    rerenderWith(1);
    expect(await within(region()).findByText(s.archived)).toBeTruthy();
    expect(within(region()).queryByText(s.answers.stateConflict)).toBeNull();
  });

  it("listingStopSection_answerAsAReloadIsDrawn_sentenceStays: the resume answers right after a re-read of the page is drawn, and its sentence is still there when the section's own re-read has answered (SV-471)", async () => {
    const own = deferred<ApiResult<ListingStops>>();
    vi.mocked(getListingStops)
      .mockResolvedValueOnce(ok(PAUSED))
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockReturnValueOnce(own.promise);
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(resumeListing).mockReturnValueOnce(answer.promise);
    const page = renderInPage(element);
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.resume }));
    fireEvent.click(within(region()).getByRole("button", { name: s.actions.resume }));

    try {
      page.answerAsAReloadIsDrawn(() => answer.resolve(changed("PUBLISHED", 8)));
      await vi.waitFor(() => expect(getListingStops).toHaveBeenCalledTimes(3));
      await vi.waitFor(() => within(region()).getByText(s.answers.resumed));
      own.resolve(ok(PUBLISHED));
      await vi.waitFor(() => within(region()).getByText(s.states.PUBLISHED));
      expect(within(region()).queryByText(s.answers.resumed)).not.toBeNull();
      expect(page.onListingChanged).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("listingStopSection_answerWhileAnotherReadRuns_sentenceStays: a re-read is running when the resume is refused, and its answer leaves the refusal's sentence; a later re-read takes it away (SV-471)", async () => {
    const running = deferred<ApiResult<ListingStops>>();
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PAUSED)).mockReturnValueOnce(running.promise).mockResolvedValueOnce(ok(PAUSED));
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(resumeListing).mockReturnValueOnce(answer.promise);
    const { onListingChanged, rerenderWith } = renderSection();
    const resumeButton = () => within(region()).getByRole("button", { name: s.actions.resume }) as HTMLButtonElement;
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.resume }));
    fireEvent.click(resumeButton());
    rerenderWith(1);
    await waitFor(() => expect(getListingStops).toHaveBeenCalledTimes(2));

    answer.resolve(http(403, "FORBIDDEN"));
    const sentence = await within(region()).findByText(s.answers.forbidden);
    expect(resumeButton().disabled).toBe(true);
    running.resolve(ok(PAUSED));
    // The button is back once the older re-read has answered.
    await waitFor(() => expect(resumeButton().disabled).toBe(false));
    expect(within(region()).queryByText(s.answers.forbidden)).not.toBeNull();
    runPendingEffects();
    expect(document.activeElement !== document.body && document.activeElement?.contains(sentence)).toBe(true);
    expect(onListingChanged).not.toHaveBeenCalled();

    rerenderWith(2);
    await waitFor(() => expect(within(region()).queryByText(s.answers.forbidden)).toBeNull());
  });

  it("listingStopSection_resumeRefused_sentenceAndReread: a resume refused 409 LISTING_STATE_CONFLICT says so and the page reads again", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PAUSED));
    vi.mocked(resumeListing).mockResolvedValueOnce(http(409, "LISTING_STATE_CONFLICT"));
    const { onListingChanged } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.resume }));
    fireEvent.click(within(region()).getByRole("button", { name: s.actions.resume }));

    expect(await within(region()).findByText(s.answers.stateConflict)).toBeTruthy();
    expect(onListingChanged).toHaveBeenCalledTimes(1);
  });

  it("listingStopSection_pauseDialog_doneClosesAndRereads: 'Pause' opens the dialog with the read's data version; after a 200 the dialog closes, the section says so and the page reads again", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(PUBLISHED)).mockReturnValue(new Promise(() => undefined));
    vi.mocked(pauseListing).mockResolvedValueOnce(changed("PAUSED", 8));
    const { onListingChanged } = renderSection();

    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.pause }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: s.dialog.pauseTitle })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: s.pauseReasons.OWNER_DEFERRAL }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: s.dialog.note }), { target: { value: "Chủ nhà hẹn." } });
    fireEvent.click(within(dialog).getByRole("button", { name: s.actions.pause }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pauseListing).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "OWNER_DEFERRAL", note: "Chủ nhà hẹn." });
    expect(onListingChanged).toHaveBeenCalledTimes(1);
    expect(within(region()).getByText(s.answers.paused)).toBeTruthy();
  });

  it("listingStopSection_reinstateDialog_onlyWithTheHint: 'Reinstate' opens the reinstatement dialog with the return sentence and the revision links", async () => {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok({ ...TAKEN_DOWN, approvedRevisionNo: 2 }));
    renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.reinstate }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: s.dialog.reinstateTitle })).toBeTruthy();
    expect(within(dialog).getByText(s.returnTo.PAUSED)).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: s.dialog.openLive }).getAttribute("href")).toBe(`/workspace/listings/${LISTING_ID}/revisions/1/review`);
    expect(within(dialog).getByRole("link", { name: s.dialog.openApproved }).getAttribute("href")).toBe(`/workspace/listings/${LISTING_ID}/revisions/2/review`);
  });

  /** The section with the reinstatement dialog open and its note typed; the next controls read answers `reread`. */
  async function openReinstatement(reread: Promise<ApiResult<ListingStops>>) {
    vi.mocked(getListingStops).mockResolvedValueOnce(ok(TAKEN_DOWN)).mockReturnValueOnce(reread);
    const view = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.reinstate }));
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox", { name: s.dialog.note }), { target: { value: "Đã kiểm tra." } });
    return view;
  }
  const inDialog = () => within(screen.getByRole("dialog"));
  const NOT_INDEPENDENT: ApiResult<never> = {
    ok: false,
    kind: "http",
    status: 403,
    code: "REVIEWER_NOT_INDEPENDENT",
    fieldErrors: [{ field: "reasons.ASSIGNED_SALE", message: "Fixed server message." }],
  };

  it("listingStopSection_reinstateNotIndependent_rereadTakesTheButtonAway: a 403 REVIEWER_NOT_INDEPENDENT keeps the dialog with its reasons and asks for one re-read; 'Reinstate' waits for it and is gone once it says the viewer may not (SV-342)", async () => {
    const reread = deferred<ApiResult<ListingStops>>();
    const { onListingChanged, rerenderWith } = await openReinstatement(reread.promise);
    vi.mocked(reinstateListing).mockResolvedValueOnce(NOT_INDEPENDENT);
    fireEvent.click(inDialog().getByRole("button", { name: s.actions.reinstate }));

    expect((await inDialog().findByRole("alert")).textContent).toBe(s.answers.notIndependent + s.notEligibleReasons.ASSIGNED_SALE);
    expect(onListingChanged).toHaveBeenCalledTimes(1);
    rerenderWith(1);
    await waitFor(() => expect(getListingStops).toHaveBeenCalledTimes(2));
    expect((inDialog().getByRole("button", { name: s.actions.reinstate }) as HTMLButtonElement).disabled).toBe(true);

    reread.resolve(ok({ ...TAKEN_DOWN, dataVersion: 8, viewerMayReinstate: false, reinstateNotEligibleReasons: ["ASSIGNED_SALE"] }));
    await waitFor(() => expect(inDialog().queryByRole("button", { name: s.actions.reinstate })).toBeNull());
    // The answer stays, said once; the note is still there to copy; the dialog closes as before.
    expect(inDialog().getByRole("alert").textContent).toBe(s.answers.notIndependent + s.notEligibleReasons.ASSIGNED_SALE);
    expect(inDialog().getAllByText(s.notEligibleReasons.ASSIGNED_SALE).length).toBe(1);
    expect((inDialog().getByRole("textbox", { name: s.dialog.note }) as HTMLTextAreaElement).value).toBe("Đã kiểm tra.");
    fireEvent.click(inDialog().getByRole("button", { name: s.actions.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reinstateListing).toHaveBeenCalledTimes(1);
  });

  it("listingStopSection_rightLostWhileOpen_dialogSaysWhy: a re-read nobody pressed for that takes the right away leaves the open dialog without 'Reinstate' and with the reasons (SV-342)", async () => {
    const { rerenderWith } = await openReinstatement(
      Promise.resolve(ok({ ...TAKEN_DOWN, dataVersion: 8, viewerMayReinstate: false, reinstateNotEligibleReasons: ["AUTHOR", "ASSIGNED_SALE"] })),
    );
    rerenderWith(1);

    await waitFor(() => expect(inDialog().queryByRole("button", { name: s.actions.reinstate })).toBeNull());
    expect(inDialog().getByText(s.notEligible)).toBeTruthy();
    expect(inDialog().getAllByRole("listitem").map((item) => item.textContent)).toEqual([s.notEligibleReasons.AUTHOR, s.notEligibleReasons.ASSIGNED_SALE]);
    // Enter in a field submits a form with no button of its own: nothing is sent.
    fireEvent.submit(inDialog().getByRole("textbox", { name: s.dialog.note }).closest("form") as HTMLFormElement);
    await Promise.resolve();
    expect(reinstateListing).not.toHaveBeenCalled();
  });

  it("listingStopSection_rightLostWhileOpen_focusOnTheReasonsOnlyWhenLost: the reasons take the focus the vanished 'Reinstate' had, and never the focus of someone in the note (SV-342)", async () => {
    for (const from of ["button", "textbox"] as const) {
      vi.mocked(getListingStops).mockReset();
      const { rerenderWith, unmount } = await openReinstatement(
        Promise.resolve(ok({ ...TAKEN_DOWN, dataVersion: 8, viewerMayReinstate: false, reinstateNotEligibleReasons: ["AUTHOR"] })),
      );
      const start = inDialog().getByRole(from, { name: from === "button" ? s.actions.reinstate : s.dialog.note });
      start.focus();
      expect(document.activeElement).toBe(start);
      rerenderWith(1);

      const reasons = await inDialog().findByText(s.notEligible);
      if (from === "button") await waitFor(() => expect(document.activeElement?.contains(reasons) && document.activeElement !== document.body).toBe(true));
      else {
        // The reasons are on screen before the effect that moves the focus has run: let it run, then look.
        runPendingEffects();
        expect(document.activeElement).toBe(start);
      }
      unmount();
    }
  });

  it("listingStopSection_dialogRefused_closesAndTheSectionSaysSo: a refusal that cannot be sent again closes either dialog; the section shows its sentence, and the page reads again when the answer asks for it (SV-342)", async () => {
    const rows: [ApiResult<never>, string, number][] = [
      [http(403, "FORBIDDEN"), s.answers.forbidden, 0],
      [http(409, "LISTING_STATE_CONFLICT"), s.answers.stateConflict, 1],
    ];
    for (const [refusal, sentence, rereads] of rows) {
      vi.mocked(getListingStops).mockReset();
      const { onListingChanged, unmount } = await openReinstatement(new Promise(() => undefined));
      vi.mocked(reinstateListing).mockResolvedValueOnce(refusal);
      fireEvent.click(inDialog().getByRole("button", { name: s.actions.reinstate }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(within(region()).getByRole("alert").textContent).toBe(sentence);
      expect(onListingChanged).toHaveBeenCalledTimes(rereads);
      unmount();
    }

    vi.mocked(getListingStops).mockReset().mockResolvedValueOnce(ok(PUBLISHED));
    vi.mocked(pauseListing).mockResolvedValueOnce(http(409, "LISTING_STATE_CONFLICT"));
    const { onListingChanged } = renderSection();
    fireEvent.click(await within(region()).findByRole("button", { name: s.actions.pause }));
    fireEvent.click(inDialog().getByRole("radio", { name: s.pauseReasons.OTHER }));
    fireEvent.change(inDialog().getByRole("textbox", { name: s.dialog.note }), { target: { value: "x" } });
    fireEvent.click(inDialog().getByRole("button", { name: s.actions.pause }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(region()).getByRole("alert").textContent).toBe(s.answers.stateConflict);
    expect(onListingChanged).toHaveBeenCalledTimes(1);
  });

  it("listingStopSection_noteAsText_noElementOrLink: a note holding markup and an address is shown exactly as typed, with no element or link of its own", async () => {
    const note = "<b>x</b> https://example.test";
    vi.mocked(getListingStops).mockResolvedValueOnce(ok({ ...TAKEN_DOWN, pause: { ...PAUSE, note }, takedown: { ...TAKEDOWN, note } }));
    renderSection();
    await within(region()).findByText(s.returnTo.PAUSED);
    // The element checks come first, so markup rendered as HTML is refused by them and not by the text query.
    expect(region().querySelector("b")).toBeNull();
    expect(region().querySelector("a")).toBeNull();
    expect(within(region()).getAllByText(note).length).toBe(2);
  });

  it("listingStopSection_noBareStateLabel: in every state no element's whole text is a state label, so the header keeps the one element of that text (E06S8-D14)", async () => {
    const reads: ListingStops[] = [
      { ...PUBLISHED, state: "UNPUBLISHED" },
      PUBLISHED,
      PAUSED,
      TAKEN_DOWN,
      { ...TAKEN_DOWN, viewerMayReinstate: false, reinstateNotEligibleReasons: ["AUTHOR"] },
      { ...PUBLISHED, state: "ARCHIVED" },
    ];
    for (const read of reads) {
      vi.mocked(getListingStops).mockResolvedValueOnce(ok(read));
      const { unmount } = renderSection();
      await waitFor(() => expect(within(region()).queryByRole("status")).toBeNull());
      expect(bareLabels().map((node) => node.textContent)).toEqual([]);
      unmount();
    }
  });
});
