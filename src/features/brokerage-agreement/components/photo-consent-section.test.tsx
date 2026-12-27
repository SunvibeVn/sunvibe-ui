import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

// The edge only: the record call, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  recordPhotoConsentWithdrawal: vi.fn(),
}));

import type { PhotoConsentLine, PhotoConsentModel } from "../lib/photo-consent-model";
import { recordPhotoConsentWithdrawal } from "../services/agreement-api";

import { PhotoConsentSection } from "./photo-consent-section";

// jsdom has the dialog element but not its methods (see agreement-draft-dialog.test.tsx).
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

const m = en.BrokerageAgreement.photoConsent;

const lineOf = (scope: "INTERIOR" | "EXTERIOR", date: string, source: string | null): PhotoConsentLine => ({
  phrase: {
    key: "photoConsent.item",
    values: { scope: { key: `photoConsent.scope.${scope}` }, channel: { key: "stop.channels.PHONE_CALL" }, date, recordedAt: "2026-12-21 10:15" },
  },
  source,
});

function renderSection(model: PhotoConsentModel) {
  const props = { onDone: vi.fn(), onChanged: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PhotoConsentSection agreementId="A1" model={model} {...props} />
    </NextIntlClientProvider>,
  );
  return props;
}

const section = () => screen.getByRole("region", { name: "Photo permission" });
const recordButton = () => within(section()).queryByRole("button", { name: "Record a withdrawal" });

describe("PhotoConsentSection (brokerage-agreement US-7, spec section 6, UF-4)", () => {
  beforeEach(() => {
    vi.mocked(recordPhotoConsentWithdrawal).mockReset();
  });

  it("photoConsentSection_records_linesWithSourceAsText: each record reads as a line with its source, in the model's order; markup in a private source stays characters", () => {
    renderSection({
      lines: [lineOf("INTERIOR", "20 Dec 2026", "<b>x</b> & <i>y</i>"), lineOf("EXTERIOR", "1 Dec 2026", null)],
      more: false,
      mayRecord: true,
    });

    expect(within(section()).getByRole("heading", { level: 2, name: "Photo permission" })).toBeTruthy();
    expect(within(section()).getAllByRole("listitem").map((item) => [...item.children].map((line) => line.textContent))).toEqual([
      [
        "Interior and common areas withdrawn (told by a phone call on 20 Dec 2026). Recorded on 2026-12-21 10:15.",
        "Source: <b>x</b> & <i>y</i>",
      ],
      ["Exterior withdrawn (told by a phone call on 1 Dec 2026). Recorded on 2026-12-21 10:15."],
    ]);
    expect(section().querySelector("b, i")).toBeNull();
    expect(within(section()).queryByText(m.none)).toBeNull();
    expect(within(section()).queryByText(m.more)).toBeNull();
    expect(recordButton()).toBeTruthy();
  });

  it("photoConsentSection_hintNoRecord_noneLineAndButton: with no record yet a viewer who may record one reads what the section is for, that nothing is recorded, and the button, which opens the dialog", () => {
    renderSection({ lines: [], more: false, mayRecord: true });

    expect(within(section()).getByText(m.intro)).toBeTruthy();
    expect(within(section()).getByText("No withdrawal recorded.")).toBeTruthy();
    expect(within(section()).queryByRole("list")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(recordButton() as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Record a photo withdrawal" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(recordPhotoConsentWithdrawal).not.toHaveBeenCalled();
  });

  it("photoConsentSection_more_olderNotShown: when the answer left older records out, the section says so", () => {
    renderSection({ lines: [lineOf("INTERIOR", "20 Dec 2026", "Called.")], more: true, mayRecord: false });

    expect(within(section()).getByText("Older records are not shown.")).toBeTruthy();
  });

  it("photoConsentSection_endedAgreementWithRecords_linesWithoutButton: without the hint the records stay, with no button and no call to record one", () => {
    renderSection({ lines: [lineOf("INTERIOR", "20 Dec 2026", "Called.")], more: false, mayRecord: false });

    expect(within(section()).getAllByRole("listitem")).toHaveLength(1);
    expect(within(section()).queryAllByRole("button")).toEqual([]);
    expect(within(section()).queryByText(m.intro)).toBeNull();
  });

  it("photoConsentSection_reload_dialogClosedRereadOnce: Reload after a change at the same time closes the dialog and reads the page again once", async () => {
    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    const props = renderSection({ lines: [], more: false, mayRecord: true });

    fireEvent.click(recordButton() as HTMLElement);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: m.dialog.typeOption.BOTH }));
    fireEvent.change(within(dialog).getByLabelText("How the owner said it"), { target: { value: "EMAIL" } });
    fireEvent.change(within(dialog).getByLabelText(m.dialog.source), { target: { value: "Email to the Sale." } });
    fireEvent.click(within(dialog).getByRole("button", { name: m.dialog.submit }));

    fireEvent.click(await within(dialog).findByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(props.onReload).toHaveBeenCalledTimes(1);
    expect(props.onDone).not.toHaveBeenCalled();
    expect(props.onChanged).not.toHaveBeenCalled();
  });
});
