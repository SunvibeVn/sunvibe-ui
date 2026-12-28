import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

// The edge only: the archive command, so no request leaves the test.
vi.mock("../services/archive-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/archive-api")>()),
  archiveListing: vi.fn(),
}));

import { archiveListing } from "../services/archive-api";

import { ArchiveDialog } from "./archive-dialog";

// jsdom has the dialog element but not its methods (as stop-reason-dialog.test.tsx does).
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

const ARCHIVED: ApiResult<ListingStateChange> = {
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, state: "ARCHIVED", dataVersion: 8, wentLiveRevisionNo: null },
};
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

type Props = { dataVersion: number; held: boolean };

function element(props: Props, onClose: () => void, onDone: () => void) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ArchiveDialog listingId={LISTING_ID} dataVersion={props.dataVersion} held={props.held} open onClose={onClose} onDone={onDone} onUnknown={async () => true} />
    </NextIntlClientProvider>
  );
}

function renderDialog(props: Partial<Props> = {}) {
  const onClose = vi.fn<() => void>();
  const onDone = vi.fn();
  const all: Props = { dataVersion: 7, held: false, ...props };
  const view = render(element(all, onClose, onDone));
  return { ...view, onClose, onDone, rerenderWith: (next: Partial<Props>) => view.rerender(element({ ...all, ...next }, onClose, onDone)) };
}

const dialog = () => screen.getByRole("dialog");
const radio = (name: string) => within(dialog()).getByRole("radio", { name }) as HTMLInputElement;
const noteBox = () => within(dialog()).getByRole("textbox", { name: a.dialog.note }) as HTMLTextAreaElement;
const submit = () => within(dialog()).getByRole("button", { name: a.dialog.submit }) as HTMLButtonElement;

function fill(reason: string, note: string) {
  fireEvent.click(radio(reason));
  fireEvent.change(noteBox(), { target: { value: note } });
}

describe("ArchiveDialog (listing-publish US-9 AC-2, spec section 6, E06S9-D3, D7, D14, SU-3, SU-4)", () => {
  beforeEach(() => {
    vi.mocked(archiveListing).mockReset();
  });

  it("archiveDialog_fields_fourGroupsNoteAndWarning: the title, the four person groups in order with none chosen, the optional note with its counter, 'This cannot be undone.' and 'Archive'", () => {
    renderDialog();
    expect(within(dialog()).getByRole("heading", { name: a.dialog.title })).toBeTruthy();
    const group = within(dialog()).getByRole("group", { name: a.dialog.reason });
    expect(within(group).getAllByRole("radio").map((box) => box.closest("label")?.textContent)).toEqual([
      a.groups.UNIT_LET,
      a.groups.CREATED_IN_ERROR,
      a.groups.ADVERTISING_ENDED,
      a.groups.OTHER,
    ]);
    expect(within(group).getAllByRole("radio").some((box) => (box as HTMLInputElement).checked)).toBe(false);
    expect(within(dialog()).queryByRole("radio", { name: a.groups.AGREEMENT_ENDED })).toBeNull();
    expect(noteBox().value).toBe("");
    expect(within(dialog()).getByText("0 / 1,000")).toBeTruthy();
    fireEvent.change(noteBox(), { target: { value: "😀".repeat(3) } });
    expect(within(dialog()).getByText("3 / 1,000")).toBeTruthy();
    expect(within(dialog()).getByText(a.dialog.irreversible)).toBeTruthy();
    expect(submit()).toBeTruthy();
  });

  it("archiveDialog_checks_beforeAnyRequest: no reason is shown on its field and nothing is sent; a blank note is no problem", async () => {
    renderDialog();
    fireEvent.change(noteBox(), { target: { value: "   " } });
    fireEvent.click(submit());
    expect(await within(dialog()).findByText(a.errors.reasonGroup)).toBeTruthy();
    expect(within(dialog()).queryByText(a.errors.note)).toBeNull();
    expect(within(dialog()).queryByText(a.errors.noteTooLong)).toBeNull();
    expect(archiveListing).not.toHaveBeenCalled();
  });

  it("archiveDialog_send_oneRequestPerClickHeld: one request with the data version, the group and the note as typed; the submit is held while it runs; a 200 reaches the section as done", async () => {
    const answer = deferred<ApiResult<ListingStateChange>>();
    vi.mocked(archiveListing).mockReturnValueOnce(answer.promise);
    const { onDone } = renderDialog();
    fill(a.groups.CREATED_IN_ERROR, " Nhập hai lần. ");
    const form = submit().form as HTMLFormElement;
    fireEvent.click(submit());
    fireEvent.click(submit());
    fireEvent.submit(form);

    await waitFor(() => expect(submit().disabled).toBe(true));
    expect(archiveListing).toHaveBeenCalledTimes(1);
    expect(archiveListing).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "CREATED_IN_ERROR", note: " Nhập hai lần. " });

    answer.resolve(ARCHIVED);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ kind: "done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(archiveListing).toHaveBeenCalledTimes(1);
  });

  it("archiveDialog_400Entries_onTheirFields: the server's note and group entries are each shown under their field, with the values kept", async () => {
    vi.mocked(archiveListing).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["note"]));
    const first = renderDialog();
    fill(a.groups.OTHER, "Nhập hai lần.");
    fireEvent.click(submit());
    expect(await within(dialog()).findByText(a.errors.note)).toBeTruthy();
    expect(noteBox().value).toBe("Nhập hai lần.");
    expect(first.onDone).not.toHaveBeenCalled();
    first.unmount();

    vi.mocked(archiveListing).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["reasonGroup"]));
    renderDialog();
    fill(a.groups.OTHER, "");
    fireEvent.click(submit());
    expect(await within(dialog()).findByText(a.errors.reasonGroup)).toBeTruthy();
  });

  it("archiveDialog_closingRefusals_reachTheSection: 403, 404 and 409 LISTING_ARCHIVED each reach the section with their own sentence, which closes the dialog and reads again", async () => {
    const rows: [ApiResult<ListingStateChange>, string][] = [
      [http(403, "FORBIDDEN"), "archive.answers.forbidden"],
      [http(404, "NOT_FOUND"), "archive.answers.notFound"],
      [http(409, "LISTING_ARCHIVED"), "archive.answers.archived"],
    ];
    for (const [result, sentenceKey] of rows) {
      vi.mocked(archiveListing).mockResolvedValueOnce(result);
      const { onDone, unmount } = renderDialog();
      fill(a.groups.UNIT_LET, "");
      fireEvent.click(submit());
      await waitFor(() => expect(onDone).toHaveBeenCalledWith({ kind: "sentence", sentenceKey }));
      unmount();
    }
  });

  it("archiveDialog_concurrent_keptAndSentAgainWithNewVersion: after 409 CONCURRENT_MODIFICATION the dialog keeps the values, says so and asks for a re-read; it waits while the page reads again, then sends the new data version", async () => {
    vi.mocked(archiveListing).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION")).mockResolvedValueOnce(ARCHIVED);
    const { onDone, rerenderWith } = renderDialog();
    fill(a.groups.ADVERTISING_ENDED, "Ngừng quảng cáo.");
    fireEvent.click(submit());

    await waitFor(() => expect(within(dialog()).getByRole("alert").textContent).toBe(a.answers.concurrent));
    expect(onDone).toHaveBeenCalledWith({ kind: "reread", sentenceKey: "archive.answers.concurrent" });
    expect(radio(a.groups.ADVERTISING_ENDED).checked).toBe(true);
    expect(noteBox().value).toBe("Ngừng quảng cáo.");

    rerenderWith({ held: true });
    expect(submit().disabled).toBe(true);
    rerenderWith({ held: false, dataVersion: 9 });
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());

    await waitFor(() => expect(archiveListing).toHaveBeenCalledTimes(2));
    expect(vi.mocked(archiveListing).mock.calls[0]?.[1]).toEqual({ dataVersion: 7, reasonGroup: "ADVERTISING_ENDED", note: "Ngừng quảng cáo." });
    expect(vi.mocked(archiveListing).mock.calls[1]?.[1]).toEqual({ dataVersion: 9, reasonGroup: "ADVERTISING_ENDED", note: "Ngừng quảng cáo." });
    await waitFor(() => expect(onDone).toHaveBeenLastCalledWith({ kind: "done" }));
  });

  it("archiveDialog_failed_sentenceInTheDialogValuesKept: an answer it does not know says 'Something went wrong. Try again.' in the dialog and keeps the values", async () => {
    vi.mocked(archiveListing).mockResolvedValueOnce(http(409, "SOMETHING_NEW"));
    renderDialog();
    fill(a.groups.OTHER, "x");
    fireEvent.click(submit());
    await waitFor(() => expect(within(dialog()).getByRole("alert").textContent).toBe(a.answers.failed));
    expect(radio(a.groups.OTHER).checked).toBe(true);
  });

  it("archiveDialog_noteAsText_noElement: a note holding markup stays text in the dialog and is sent as typed", async () => {
    vi.mocked(archiveListing).mockResolvedValueOnce(ARCHIVED);
    const { onDone } = renderDialog();
    fill(a.groups.OTHER, "<b>x</b> https://example.test");
    expect(dialog().querySelector("b")).toBeNull();
    expect(dialog().querySelector("a")).toBeNull();
    fireEvent.click(submit());
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ kind: "done" }));
    expect(archiveListing).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 7, reasonGroup: "OTHER", note: "<b>x</b> https://example.test" });
  });

  it("archiveDialog_cancel_closesWithoutRequest: 'Cancel' closes the dialog and sends nothing", () => {
    const { onClose } = renderDialog();
    fill(a.groups.OTHER, "x");
    fireEvent.click(within(dialog()).getByRole("button", { name: a.dialog.cancel }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(archiveListing).not.toHaveBeenCalled();
  });
});
