import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

// The edges only: the two commands, so no request leaves the test.
vi.mock("../services/stop-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/stop-api")>()),
  pauseListing: vi.fn(),
  takeDownListing: vi.fn(),
}));

import { pauseListing, takeDownListing } from "../services/stop-api";

import { StopReasonDialog } from "./stop-reason-dialog";

// jsdom has the dialog element but not its methods (as agreement-stop-section.test.tsx does).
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

const ok = (state: ListingStateChange["state"], dataVersion: number): ApiResult<ListingStateChange> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, state, dataVersion, wentLiveRevisionNo: null },
});
const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

type Props = { kind: "pause" | "takedown"; dataVersion: number; held: boolean };

function element(props: Props, onClose: () => void, onDone: () => void) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <StopReasonDialog
        kind={props.kind}
        listingId={LISTING_ID}
        dataVersion={props.dataVersion}
        held={props.held}
        open
        onClose={onClose}
        onDone={onDone}
        onUnknown={async () => true}
      />
    </NextIntlClientProvider>
  );
}

function renderDialog(props: Partial<Props> = {}) {
  const onClose = vi.fn<() => void>();
  const onDone = vi.fn();
  const all: Props = { kind: "pause", dataVersion: 7, held: false, ...props };
  const view = render(element(all, onClose, onDone));
  return { ...view, onClose, onDone, rerenderWith: (next: Partial<Props>) => view.rerender(element({ ...all, ...next }, onClose, onDone)) };
}

const dialog = () => screen.getByRole("dialog");
const radio = (name: string) => within(dialog()).getByRole("radio", { name }) as HTMLInputElement;
const noteBox = () => within(dialog()).getByRole("textbox", { name: s.dialog.note }) as HTMLTextAreaElement;
const submit = (name: string) => within(dialog()).getByRole("button", { name }) as HTMLButtonElement;

function fill(reason: string, note: string) {
  fireEvent.click(radio(reason));
  fireEvent.change(noteBox(), { target: { value: note } });
}

describe("StopReasonDialog (listing-publish US-8 AC-1, AC-3, AC-5, spec section 6, E06S8-D14, SU-2)", () => {
  beforeEach(() => {
    vi.mocked(pauseListing).mockReset();
    vi.mocked(takeDownListing).mockReset();
  });

  it("stopReasonDialog_closedLists_eachKindItsReasons: the pause offers its three reasons, the urgent unpublish its four safety reasons, none chosen, each with its own submit", () => {
    const pause = renderDialog();
    expect(within(dialog()).getByRole("heading", { name: s.dialog.pauseTitle })).toBeTruthy();
    const pauseGroup = within(dialog()).getByRole("group", { name: s.dialog.reason });
    expect(within(pauseGroup).getAllByRole("radio").map((box) => box.closest("label")?.textContent)).toEqual([
      s.pauseReasons.OWNER_DEFERRAL,
      s.pauseReasons.CONTENT_EDIT,
      s.pauseReasons.OTHER,
    ]);
    expect(within(pauseGroup).getAllByRole("radio").some((box) => (box as HTMLInputElement).checked)).toBe(false);
    expect(submit(s.actions.pause)).toBeTruthy();
    pause.unmount();

    renderDialog({ kind: "takedown" });
    expect(within(dialog()).getByRole("heading", { name: s.dialog.takedownTitle })).toBeTruthy();
    const takedownGroup = within(dialog()).getByRole("group", { name: s.dialog.reason });
    expect(within(takedownGroup).getAllByRole("radio").map((box) => box.closest("label")?.textContent)).toEqual([
      s.takedownReasons.SUSPECTED_FRAUD,
      s.takedownReasons.COMPLAINT,
      s.takedownReasons.SERIOUS_DATA_ERROR,
      s.takedownReasons.OWNER_URGENT_REPORT,
    ]);
    expect(submit(s.actions.takeDown)).toBeTruthy();
  });

  it("stopReasonDialog_counter_codePointsOfTheStoredNote: the counter reads 'n / 1,000' in code points of the note as stored; 1,000 emoji read 1,000 / 1,000", () => {
    renderDialog();
    expect(within(dialog()).getByText("0 / 1,000")).toBeTruthy();
    fireEvent.change(noteBox(), { target: { value: "  ab\r\nc " } });
    expect(within(dialog()).getByText("4 / 1,000")).toBeTruthy();
    fireEvent.change(noteBox(), { target: { value: "😀".repeat(1000) } });
    expect(within(dialog()).getByText("1,000 / 1,000")).toBeTruthy();
  });

  it("stopReasonDialog_checks_beforeAnyRequest: no reason and no note are each shown on their field and nothing is sent", async () => {
    renderDialog();
    fireEvent.click(submit(s.actions.pause));
    expect(await within(dialog()).findByText(s.errors.reasonGroup)).toBeTruthy();
    expect(within(dialog()).getByText(s.errors.noteRequired)).toBeTruthy();
    expect(pauseListing).not.toHaveBeenCalled();
  });

  it("stopReasonDialog_fieldRefused_focusOnTheFirstProblem: with no reason the first choice takes the focus, with a reason and no note the note does, and so does a 400 note entry (SV-342)", async () => {
    renderDialog();
    fireEvent.click(submit(s.actions.pause));
    expect(await within(dialog()).findByText(s.errors.reasonGroup)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(radio(s.pauseReasons.OWNER_DEFERRAL)));

    fireEvent.click(radio(s.pauseReasons.CONTENT_EDIT));
    fireEvent.click(submit(s.actions.pause));
    await waitFor(() => expect(document.activeElement).toBe(noteBox()));
    expect(within(dialog()).queryByText(s.errors.reasonGroup)).toBeNull();
    expect(pauseListing).not.toHaveBeenCalled();

    noteBox().blur();
    vi.mocked(pauseListing).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["note"]));
    fireEvent.change(noteBox(), { target: { value: "Đổi ảnh phòng." } });
    fireEvent.click(submit(s.actions.pause));
    expect(await within(dialog()).findByText(s.errors.note)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(noteBox()));
  });

  it("stopReasonDialog_send_oneRequestHeldDone: one request with the data version, the group and the note as typed; the submit is held while it runs; a 200 reaches the section as done", async () => {
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(pauseListing).mockReturnValueOnce(answer.promise);
    const { onDone } = renderDialog();
    fill(s.pauseReasons.OWNER_DEFERRAL, " Chủ nhà hẹn tuần sau. ");
    fireEvent.click(submit(s.actions.pause));

    await waitFor(() => expect(pauseListing).toHaveBeenCalledTimes(1));
    expect(pauseListing).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "OWNER_DEFERRAL", note: " Chủ nhà hẹn tuần sau. " });
    await waitFor(() => expect(submit(s.actions.pause).disabled).toBe(true));
    fireEvent.click(submit(s.actions.pause));
    expect(pauseListing).toHaveBeenCalledTimes(1);

    answer.resolve(ok("PAUSED", 8));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ kind: "done", wentLiveRevisionNo: null }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("stopReasonDialog_answers_sentenceOrField: each refusal shows its sentence in the dialog and reaches the section; a 400 note entry is shown under the note", async () => {
    const rows: [ApiResult<ListingStateChange>, string][] = [
      [http(403, "FORBIDDEN"), s.answers.forbidden],
      [http(404, "NOT_FOUND"), s.answers.notFound],
      [http(409, "LISTING_STATE_CONFLICT"), s.answers.stateConflict],
      [http(409, "LISTING_ARCHIVED"), s.answers.archived],
      [http(409, "SOMETHING_NEW"), s.answers.failed],
    ];
    for (const [result, sentence] of rows) {
      vi.mocked(takeDownListing).mockResolvedValueOnce(result);
      const { onDone, unmount } = renderDialog({ kind: "takedown" });
      fill(s.takedownReasons.COMPLAINT, "Khách báo sai giá.");
      fireEvent.click(submit(s.actions.takeDown));
      await waitFor(() => expect(within(dialog()).getByRole("alert").textContent).toBe(sentence));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ kind: "sentence" }));
      unmount();
    }

    vi.mocked(takeDownListing).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["note"]));
    renderDialog({ kind: "takedown" });
    fill(s.takedownReasons.COMPLAINT, "Khách báo sai giá.");
    fireEvent.click(submit(s.actions.takeDown));
    expect(await within(dialog()).findByText(s.errors.note)).toBeTruthy();
  });

  it("stopReasonDialog_concurrent_keepsValuesAndSaysSo: after 409 CONCURRENT_MODIFICATION the dialog keeps the chosen reason and the typed note, says the listing changed and asks the section for a re-read", async () => {
    vi.mocked(pauseListing).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
    const { onDone } = renderDialog();
    fill(s.pauseReasons.CONTENT_EDIT, "Đổi ảnh phòng.");
    fireEvent.click(submit(s.actions.pause));

    await waitFor(() => expect(within(dialog()).getByRole("alert").textContent).toBe(s.answers.concurrent));
    expect(onDone).toHaveBeenCalledWith({ kind: "sentence", sentenceKey: "stops.answers.concurrent", reread: true, keepValues: true });
    expect(radio(s.pauseReasons.CONTENT_EDIT).checked).toBe(true);
    expect(noteBox().value).toBe("Đổi ảnh phòng.");
  });

  it("stopReasonDialog_sentAgainAfterReread_newVersionKeptValues: the dialog waits while the section re-reads, then sends the re-read's data version with the kept values (Review Focus 5)", async () => {
    vi.mocked(pauseListing).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION")).mockResolvedValueOnce(ok("PAUSED", 9));
    const { onDone, rerenderWith } = renderDialog();
    fill(s.pauseReasons.CONTENT_EDIT, "Đổi ảnh phòng.");
    fireEvent.click(submit(s.actions.pause));
    await waitFor(() => expect(within(dialog()).getByRole("alert").textContent).toBe(s.answers.concurrent));

    rerenderWith({ held: true });
    expect(submit(s.actions.pause).disabled).toBe(true);
    rerenderWith({ held: false, dataVersion: 8 });
    expect(submit(s.actions.pause).disabled).toBe(false);
    fireEvent.click(submit(s.actions.pause));

    await waitFor(() => expect(pauseListing).toHaveBeenCalledTimes(2));
    expect(vi.mocked(pauseListing).mock.calls[0]?.[1]).toEqual({ dataVersion: 7, reasonGroup: "CONTENT_EDIT", note: "Đổi ảnh phòng." });
    expect(vi.mocked(pauseListing).mock.calls[1]?.[1]).toEqual({ dataVersion: 8, reasonGroup: "CONTENT_EDIT", note: "Đổi ảnh phòng." });
    await waitFor(() => expect(onDone).toHaveBeenLastCalledWith({ kind: "done", wentLiveRevisionNo: null }));
  });

  it("stopReasonDialog_cancel_closesWithoutRequest: 'Cancel' closes the dialog and sends nothing", () => {
    const { onClose } = renderDialog();
    fill(s.pauseReasons.OTHER, "x");
    fireEvent.click(within(dialog()).getByRole("button", { name: s.actions.cancel }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(pauseListing).not.toHaveBeenCalled();
  });
});
