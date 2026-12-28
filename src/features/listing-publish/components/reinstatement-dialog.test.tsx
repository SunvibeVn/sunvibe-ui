import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ListingStateChange } from "../types";

// The edge only: the reinstatement, so no request leaves the test.
vi.mock("../services/stop-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/stop-api")>()),
  reinstateListing: vi.fn(),
}));

import { reinstateListing } from "../services/stop-api";

import { ReinstatementDialog } from "./reinstatement-dialog";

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

/** Urgently unpublished from Published at 10:00 Vietnam time, for a complaint. */
const TAKEDOWN = {
  reasonKey: "stops.takedownReasons.COMPLAINT",
  note: "Khách báo sai giá.",
  takenDownAt: "2026-11-29T03:00:00Z",
  returnKey: "stops.returnTo.PUBLISHED",
} as const;

const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingStateChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "The caller may not decide this revision." })),
});

function renderDialog(
  numbers: { liveRevisionNo: number | null; approvedRevisionNo: number | null } = { liveRevisionNo: 1, approvedRevisionNo: 2 },
  takedown: ComponentProps<typeof ReinstatementDialog>["takedown"] = TAKEDOWN,
) {
  const onClose = vi.fn<() => void>();
  const onDone = vi.fn();
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ReinstatementDialog
        listingId={LISTING_ID}
        dataVersion={10}
        takedown={takedown}
        mayReinstate
        notEligibleKeys={[]}
        liveRevisionNo={numbers.liveRevisionNo}
        approvedRevisionNo={numbers.approvedRevisionNo}
        held={false}
        open
        onClose={onClose}
        onDone={onDone}
        onUnknown={async () => true}
      />
    </NextIntlClientProvider>,
  );
  return { ...view, onClose, onDone };
}

const dialog = () => screen.getByRole("dialog");
const noteBox = () => within(dialog()).getByRole("textbox", { name: s.dialog.note }) as HTMLTextAreaElement;
const submit = () => within(dialog()).getByRole("button", { name: s.actions.reinstate }) as HTMLButtonElement;

describe("ReinstatementDialog (listing-publish US-8 AC-4, E-14, spec section 6, E06S8-D12, D14, SU-3)", () => {
  beforeEach(() => {
    vi.mocked(reinstateListing).mockReset();
  });

  it("reinstatementDialog_takedownAndReturn_shownAsText: the takedown's reason, time and note, and the state the listing returns to", () => {
    renderDialog();
    expect(within(dialog()).getByRole("heading", { name: s.dialog.reinstateTitle })).toBeTruthy();
    expect(within(dialog()).getByText(/^Urgently unpublished since Nov 29, 2026, 10:00\sAM: Complaint\.$/)).toBeTruthy();
    expect(within(dialog()).getByText("Khách báo sai giá.")).toBeTruthy();
    expect(within(dialog()).getByText(s.returnTo.PUBLISHED)).toBeTruthy();
  });

  it("reinstatementDialog_noteAsText_noElementOrLink: a takedown note holding markup and an address is shown exactly as typed, with no element or link of its own (SV-342)", () => {
    const note = '<b>x</b> <a href="https://example.test">y</a> https://example.test';
    renderDialog({ liveRevisionNo: null, approvedRevisionNo: null }, { ...TAKEDOWN, note });
    // The element checks come first, so markup rendered as HTML is refused by them and not by the text query.
    expect(dialog().querySelector("b, a")).toBeNull();
    expect(within(dialog()).getByText(note)).toBeTruthy();
  });

  it("reinstatementDialog_noteRefused_focusOnTheNote: a note the form's check or a 400 entry refuses takes the focus (SV-342)", async () => {
    renderDialog();
    fireEvent.click(submit());
    expect(await within(dialog()).findByText(s.errors.noteRequired)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(noteBox()));

    noteBox().blur();
    vi.mocked(reinstateListing).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["note"]));
    fireEvent.change(noteBox(), { target: { value: "Đã kiểm tra." } });
    fireEvent.click(submit());
    expect(await within(dialog()).findByText(s.errors.note)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(noteBox()));
  });

  it("reinstatementDialog_revisionLinks_onlyForTheNumbersGiven: 'Open the live revision' and 'Open the approved revision' link to their review pages, each only when the read names its revision", () => {
    const both = renderDialog();
    expect(within(dialog()).getByRole("link", { name: s.dialog.openLive }).getAttribute("href")).toBe(`/workspace/listings/${LISTING_ID}/revisions/1/review`);
    expect(within(dialog()).getByRole("link", { name: s.dialog.openApproved }).getAttribute("href")).toBe(
      `/workspace/listings/${LISTING_ID}/revisions/2/review`,
    );
    both.unmount();

    const liveOnly = renderDialog({ liveRevisionNo: 3, approvedRevisionNo: null });
    expect(within(dialog()).getByRole("link", { name: s.dialog.openLive }).getAttribute("href")).toBe(`/workspace/listings/${LISTING_ID}/revisions/3/review`);
    expect(within(dialog()).queryByRole("link", { name: s.dialog.openApproved })).toBeNull();
    liveOnly.unmount();

    renderDialog({ liveRevisionNo: null, approvedRevisionNo: null });
    expect(within(dialog()).queryAllByRole("link")).toEqual([]);
  });

  it("reinstatementDialog_send_checkThenOneRequest: a blank note is shown on its field and nothing is sent; then one request with the data version and the note as typed, and a 200 reaches the section as done", async () => {
    vi.mocked(reinstateListing).mockResolvedValueOnce({
      ok: true,
      status: 200,
      replayed: false,
      data: { listingId: LISTING_ID, state: "PUBLISHED", dataVersion: 11, wentLiveRevisionNo: 2 },
    });
    const { onDone } = renderDialog();
    fireEvent.change(noteBox(), { target: { value: "   " } });
    fireEvent.click(submit());
    expect(await within(dialog()).findByText(s.errors.noteRequired)).toBeTruthy();
    expect(reinstateListing).not.toHaveBeenCalled();

    fireEvent.change(noteBox(), { target: { value: " Đã kiểm tra với chủ nhà.\n" } });
    fireEvent.click(submit());
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ kind: "done", wentLiveRevisionNo: 2 }));
    expect(reinstateListing).toHaveBeenCalledTimes(1);
    expect(reinstateListing).toHaveBeenCalledWith(LISTING_ID, { dataVersion: 10, note: " Đã kiểm tra với chủ nhà.\n" });
  });

  it("reinstatementDialog_notIndependent_itsReasons: a 403 REVIEWER_NOT_INDEPENDENT says the listing was not reinstated with one sentence per reason, in the answer's order", async () => {
    vi.mocked(reinstateListing).mockResolvedValueOnce(http(403, "REVIEWER_NOT_INDEPENDENT", ["reasons.AUTHOR", "reasons.ASSIGNED_SALE"]));
    const { onDone } = renderDialog();
    fireEvent.change(noteBox(), { target: { value: "Đã kiểm tra." } });
    fireEvent.click(submit());

    const alert = await within(dialog()).findByRole("alert");
    expect(within(alert).getByText(s.answers.notIndependent)).toBeTruthy();
    expect(within(alert).getAllByRole("listitem").map((item) => item.textContent)).toEqual([s.notEligibleReasons.AUTHOR, s.notEligibleReasons.ASSIGNED_SALE]);
    expect(onDone).toHaveBeenCalledWith({
      kind: "notIndependent",
      reasonKeys: ["stops.notEligibleReasons.AUTHOR", "stops.notEligibleReasons.ASSIGNED_SALE"],
    });
  });

  it("reinstatementDialog_concurrent_keepsTheNote: after 409 CONCURRENT_MODIFICATION the note stays as typed with the changed-meanwhile sentence", async () => {
    vi.mocked(reinstateListing).mockResolvedValueOnce(http(409, "CONCURRENT_MODIFICATION"));
    renderDialog();
    fireEvent.change(noteBox(), { target: { value: "Đã kiểm tra." } });
    fireEvent.click(submit());

    await waitFor(() => expect(within(dialog()).getByRole("alert").textContent).toBe(s.answers.concurrent));
    expect(noteBox().value).toBe("Đã kiểm tra.");
  });
});
