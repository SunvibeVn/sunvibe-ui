import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

// The edge only: every call the two dialogs may make, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  getAgreement: vi.fn(),
  listAgreements: vi.fn(),
  recordPaper: vi.fn(),
  recordNotSigned: vi.fn(),
}));

import { type PaperRecordPart, paperRecordPart } from "../lib/paper-record-model";
import { getAgreement, listAgreements, recordNotSigned, recordPaper } from "../services/agreement-api";
import type { BrokerageAgreementDetail } from "../types";

import { PaperRecordSection } from "./paper-record-section";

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

const p = en.BrokerageAgreement.paperRecord;
const n = en.BrokerageAgreement.notSigned;

const DETAIL: BrokerageAgreementDetail = {
  agreementId: "A1",
  unitCode: "TD-1",
  status: "AWAITING_CONFIRMATION",
  dataVersion: 7,
  viewerIsAssignedSale: true,
  paperRecordStatement: { version: "brokerage-paper-record-2026-12", text: "I compared the signed paper document with version 2." },
  versions: [
    { versionNo: 1, status: "OWNER_REJECTED" },
    {
      versionNo: 2,
      status: "AWAITING_OWNER",
      startDate: "2027-01-01",
      endDate: "2027-06-30",
      sentAt: "2026-12-08T03:00:00Z",
      answerBy: "2026-12-15T03:00:00Z",
    },
  ],
};

function renderSection(part: PaperRecordPart | null, viewerIsAssignedSale: boolean) {
  const props = { onRecorded: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PaperRecordSection part={part} viewerIsAssignedSale={viewerIsAssignedSale} {...props} />
    </NextIntlClientProvider>,
  );
  return { ...view, props };
}

describe("PaperRecordSection (brokerage-agreement E05-S11, US-2 AC-1, BR-16, UF-1)", () => {
  beforeEach(() => {
    for (const call of [getAgreement, listAgreements, recordPaper, recordNotSigned]) vi.mocked(call).mockReset();
  });

  it("paperRecordSection_assignee_bothButtonsAndDeadline: the assignee sees the region with its deadline and both buttons, each opening its dialog", () => {
    renderSection(paperRecordPart(DETAIL), true);

    const region = screen.getByRole("region", { name: p.title });
    expect(within(region).getByText(/^Record the signed agreement by /).textContent).toMatch(
      /^Record the signed agreement by Dec 15, 2026.*10:00/,
    );

    fireEvent.click(within(region).getByRole("button", { name: p.open }));
    const record = screen.getByRole("dialog", { name: p.dialogTitle });
    fireEvent.click(within(record).getByRole("button", { name: p.keep }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(within(region).getByRole("button", { name: n.open }));
    const notSigned = screen.getByRole("dialog", { name: "Owner did not sign version 2" });
    fireEvent.click(within(notSigned).getByRole("button", { name: n.keep }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Opening a dialog reads and sends nothing.
    for (const call of [getAgreement, listAgreements, recordPaper, recordNotSigned]) expect(call).not.toHaveBeenCalled();
  });

  it("paperRecordSection_notAssigneeOrNoStatement_nothing: a manager, or a detail without the recording statement, shows nothing", () => {
    const manager = renderSection(paperRecordPart({ ...DETAIL, viewerIsAssignedSale: false }), false);
    expect(manager.container.innerHTML).toBe("");
    manager.unmount();

    const noStatement = paperRecordPart({ ...DETAIL, paperRecordStatement: null });
    expect(noStatement).toBeNull();
    const assignee = renderSection(noStatement, true);
    expect(assignee.container.innerHTML).toBe("");
    expect(screen.queryByRole("button", { name: p.open })).toBeNull();
    expect(screen.queryByRole("button", { name: n.open })).toBeNull();
  });
});
