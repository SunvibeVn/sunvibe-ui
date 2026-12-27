import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { BrokerageAgreementDetail } from "../types";

// The edge only: the detail call, the new-draft call and the calls of the signed agreement's dialogs (E05-S11), so no
// request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  getAgreement: vi.fn(),
  openDraft: vi.fn(),
  listAgreements: vi.fn(),
  recordPaper: vi.fn(),
  recordNotSigned: vi.fn(),
  recordPhotoConsentWithdrawal: vi.fn(),
}));

import { getAgreement, listAgreements, openDraft, recordNotSigned, recordPaper } from "../services/agreement-api";
import { recordPhotoConsentWithdrawal } from "../services/agreement-api";

import { AgreementDetailView } from "./agreement-detail-view";

const m = en.BrokerageAgreement.detail;
const AGREEMENT_ID = "01JF000000000000000000000A";

/** The answer of spec section 4's example. */
const DETAIL: BrokerageAgreementDetail = {
  agreementId: AGREEMENT_ID,
  status: "DRAFTING",
  transactionType: "LONG_TERM_RENT",
  unitId: "01JE000000000000000000000U",
  unitCode: "P101",
  basisLeadId: "01JE2EHEAD0000000000000015",
  createdAt: "2026-11-20T03:15:00Z",
  versions: [{ versionNo: 1, status: "DRAFT", startDate: "2027-01-01", endDate: "2027-12-31", createdAt: "2026-11-20T03:15:00Z" }],
};

const answered = (data: BrokerageAgreementDetail): ApiResult<BrokerageAgreementDetail> => ({
  ok: true,
  status: 200,
  replayed: false,
  data,
});
const http = (status: number, code: string, correlationId?: string): ApiResult<BrokerageAgreementDetail> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: [],
  ...(correlationId === undefined ? {} : { correlationId }),
});

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <AgreementDetailView agreementId={AGREEMENT_ID} />
    </NextIntlClientProvider>,
  );
}

describe("AgreementDetailView (brokerage-agreement E05-S2, spec section 6)", () => {
  beforeEach(() => {
    vi.mocked(getAgreement).mockReset();
  });

  it("agreementDetailView_ready_headerAndVersion: loading, then the header and version 1 with its calendar dates", async () => {
    let answer: (result: ApiResult<BrokerageAgreementDetail>) => void = () => undefined;
    vi.mocked(getAgreement).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderView();

    expect(screen.getByRole("status").textContent).toBe(m.loading);
    answer(answered(DETAIL));

    expect(await screen.findByRole("heading", { level: 1, name: m.title })).toBeTruthy();
    expect(screen.queryByText(m.loading)).toBeNull();
    expect(screen.getByText("Drafting")).toBeTruthy();
    expect(screen.getByText("Long-term rental")).toBeTruthy();
    expect(screen.getByText("P101")).toBeTruthy();
    expect(screen.getByText(/Nov 20, 2026/).textContent).toMatch(/10:15/);
    for (const label of [m.status, m.transactionType, m.unit, m.createdAt]) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByRole("link", { name: m.openLead }).getAttribute("href")).toBe(
      "/workspace/owner-leads/01JE2EHEAD0000000000000015",
    );

    const versions = screen.getByRole("region", { name: m.versions });
    const [version] = within(versions).getAllByRole("listitem");
    expect(within(version as HTMLElement).getByText("Version 1")).toBeTruthy();
    expect(within(version as HTMLElement).getByText("Draft")).toBeTruthy();
    expect(within(version as HTMLElement).getByText(m.startDate)).toBeTruthy();
    expect(within(version as HTMLElement).getByText("1 Jan 2027")).toBeTruthy();
    expect(within(version as HTMLElement).getByText(m.endDate)).toBeTruthy();
    expect(within(version as HTMLElement).getByText("31 Dec 2027")).toBeTruthy();
    expect(getAgreement).toHaveBeenCalledTimes(1);
    expect(getAgreement).toHaveBeenCalledWith(AGREEMENT_ID);
  });

  it("agreementDetailView_noCode_noCodeText: a unit with no code says so", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered({ ...DETAIL, unitCode: null }));
    renderView();

    expect(await screen.findByText(m.noCode)).toBeTruthy();
  });

  it("agreementDetailView_notFoundOrForbidden_notAvailable: a 404 and a 403 say the agreement is not available", async () => {
    for (const answer of [http(404, "NOT_FOUND", "c-1"), http(403, "FORBIDDEN", "c-2")]) {
      vi.mocked(getAgreement).mockResolvedValue(answer);
      const { unmount } = renderView();

      expect(await screen.findByText(m.notFound)).toBeTruthy();
      expect(screen.queryByRole("heading", { level: 1, name: m.title })).toBeNull();
      expect(screen.queryByText(/Support code/)).toBeNull();

      unmount();
      vi.mocked(getAgreement).mockReset();
    }
  });

  it("agreementDetailView_failedRead_retryReadsAgain: a failed read says so with its support code, and Try again reads again", async () => {
    vi.mocked(getAgreement).mockResolvedValueOnce(http(500, "INTERNAL_ERROR", "c-7"));
    renderView();

    expect(await screen.findByText(m.loadFailed)).toBeTruthy();
    expect(screen.getByText("Support code: c-7")).toBeTruthy();

    vi.mocked(getAgreement).mockResolvedValueOnce(answered(DETAIL));
    fireEvent.click(screen.getByRole("button", { name: m.retry }));

    expect(await screen.findByRole("heading", { level: 1, name: m.title })).toBeTruthy();
    expect(screen.queryByText(m.loadFailed)).toBeNull();
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(vi.mocked(getAgreement).mock.calls.map(([id]) => id)).toEqual([AGREEMENT_ID, AGREEMENT_ID]);
  });

  it("agreementDetailView_unknownStatus_anotherState: a state this UI does not know is shown, never dropped", async () => {
    vi.mocked(getAgreement).mockResolvedValue(
      answered({
        ...DETAIL,
        status: "PAUSED" as BrokerageAgreementDetail["status"],
        versions: [{ ...DETAIL.versions?.[0], status: "WITHDRAWN" as never }],
      }),
    );
    renderView();

    await screen.findByRole("heading", { level: 1, name: m.title });
    expect(screen.getAllByText("Another state")).toHaveLength(2);
  });

  it("agreementDetailView_sentVersion_sentLineAndBothProposedLines: a sent version shows its state, when it was sent and both proposed lines once, and no action (brokerage-agreement E05-S4, UF-3, S4-D15)", async () => {
    vi.mocked(getAgreement).mockResolvedValue(
      answered({
        ...DETAIL,
        status: "AWAITING_CONFIRMATION",
        dataVersion: 2,
        viewerIsAssignedSale: true,
        versions: [
          {
            versionNo: 1,
            status: "AWAITING_OWNER",
            startDate: "2027-01-01",
            endDate: "2027-12-31",
            createdAt: "2026-11-20T03:15:00Z",
            sentAt: "2026-11-21T03:15:00.123456Z",
          },
        ],
      }),
    );
    renderView();

    await screen.findByRole("heading", { level: 1, name: m.title });
    expect(screen.getByText("Awaiting confirmation")).toBeTruthy();
    const versions = screen.getByRole("region", { name: m.versions });
    const [version] = within(versions).getAllByRole("listitem");
    expect(within(version as HTMLElement).getByText("Awaiting the signed agreement")).toBeTruthy();
    expect(within(version as HTMLElement).getByText(/^Locked for signing: /).textContent).toMatch(/Nov 21, 2026.*10:15/);
    expect(screen.getAllByText("Proposed terms: not confirmed by the owner yet.")).toHaveLength(1);
    expect(screen.getAllByText("Proposed fee policy: not confirmed by the owner yet.")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Edit the draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Lock for signing" })).toBeNull();
  });
});

describe("AgreementDetailView, the owner's answer and a new draft (brokerage-agreement E05-S5, S5-D10, S5-D13, UF-1)", () => {
  beforeEach(() => {
    vi.mocked(getAgreement).mockReset();
    vi.mocked(openDraft).mockReset();
  });

  const REJECTED = {
    versionNo: 1,
    status: "OWNER_REJECTED",
    startDate: "2027-01-01",
    endDate: "2027-12-31",
    createdAt: "2026-11-20T03:15:00Z",
    sentAt: "2026-11-21T03:15:00Z",
    answerBy: "2026-11-28T03:15:00Z",
    ownerAnsweredAt: "2026-11-22T03:15:00Z",
    ownerRejectionReason: "The rent is too low.",
  } as const satisfies NonNullable<BrokerageAgreementDetail["versions"]>[number];

  it("agreementDetailView_rejectedVersion_answerLinesAndOpenDraft: a declined version shows when and why; the assigned Sale opens a new draft once, and the page then shows version 2 as a draft to edit and send", async () => {
    vi.mocked(getAgreement)
      .mockResolvedValueOnce(answered({ ...DETAIL, status: "DRAFTING", dataVersion: 3, viewerIsAssignedSale: true, versions: [REJECTED] }))
      .mockResolvedValueOnce(
        answered({
          ...DETAIL,
          status: "DRAFTING",
          dataVersion: 4,
          viewerIsAssignedSale: true,
          versions: [
            REJECTED,
            { versionNo: 2, status: "DRAFT", startDate: "2027-01-01", endDate: "2027-12-31", createdAt: "2026-11-23T03:15:00Z" },
          ],
        }),
      );
    vi.mocked(openDraft).mockResolvedValueOnce({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();

    await screen.findByRole("heading", { level: 1, name: m.title });
    const versions = screen.getByRole("region", { name: m.versions });
    expect(within(versions).getByText("Owner declined")).toBeTruthy();
    expect(within(versions).getByText(/^Declined online by the owner on /).textContent).toMatch(/Nov 22, 2026.*10:15/);
    expect(within(versions).getByText("Reason: The rent is too low.")).toBeTruthy();
    expect(screen.getByText(en.BrokerageAgreement.newDraft.notice)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit the draft" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: en.BrokerageAgreement.newDraft.open }));

    expect(await screen.findByText("Version 2")).toBeTruthy();
    expect(vi.mocked(openDraft).mock.calls.map((call) => call.slice(0, 2))).toEqual([[AGREEMENT_ID, { expectedDataVersion: 3 }]]);
    expect(getAgreement).toHaveBeenCalledTimes(2);
    const [, second] = within(screen.getByRole("region", { name: m.versions })).getAllByRole("listitem");
    expect(within(second as HTMLElement).getByText("Draft")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit the draft" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lock for signing" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: en.BrokerageAgreement.newDraft.open })).toBeNull();
  });

  it("agreementDetailView_newDraftNotAllowed_reloadsWithItsText: a new draft refused for a pending version says so and the page reads the agreement again", async () => {
    vi.mocked(getAgreement)
      .mockResolvedValueOnce(answered({ ...DETAIL, status: "DRAFTING", dataVersion: 3, viewerIsAssignedSale: true, versions: [REJECTED] }))
      .mockResolvedValueOnce(
        answered({
          ...DETAIL,
          status: "AWAITING_CONFIRMATION",
          dataVersion: 5,
          viewerIsAssignedSale: true,
          versions: [REJECTED, { ...REJECTED, versionNo: 2, status: "AWAITING_OWNER", ownerAnsweredAt: null, ownerRejectionReason: null }],
        }),
      );
    vi.mocked(openDraft).mockResolvedValueOnce({
      ok: false,
      kind: "http",
      status: 409,
      code: "AGREEMENT_NEW_DRAFT_NOT_ALLOWED",
      fieldErrors: [],
    });
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: en.BrokerageAgreement.newDraft.open }));

    expect(await screen.findByText(en.BrokerageAgreement.newDraft.pending)).toBeTruthy();
    expect(await screen.findByText("Version 2")).toBeTruthy();
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: en.BrokerageAgreement.newDraft.open })).toBeNull();
  });

  it("agreementDetailView_newDraftNotAllowed_focusOnTheSentence: once the page is read again, the sentence that a version is still pending takes the focus, not the title (SV-313)", async () => {
    vi.mocked(getAgreement)
      .mockResolvedValueOnce(answered({ ...DETAIL, status: "DRAFTING", dataVersion: 3, viewerIsAssignedSale: true, versions: [REJECTED] }))
      .mockResolvedValueOnce(answered({ ...DETAIL, status: "AWAITING_CONFIRMATION", dataVersion: 5, viewerIsAssignedSale: true, versions: [REJECTED] }));
    vi.mocked(openDraft).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "AGREEMENT_NEW_DRAFT_NOT_ALLOWED", fieldErrors: [] });
    renderView();
    const open = await screen.findByRole("button", { name: en.BrokerageAgreement.newDraft.open });
    open.focus();
    fireEvent.click(open);

    const sentence = await screen.findByText(en.BrokerageAgreement.newDraft.pending);
    await waitFor(() => expect(document.activeElement).toBe(sentence.closest('[tabindex="-1"]')));
    expect(document.activeElement?.tagName).toBe("DIV");
  });

  it("agreementDetailView_answerLines_eachState: the deadline, a confirmation, a declined version without a reason and a lapse each read their line", async () => {
    const at = (versionNo: number, version: Partial<NonNullable<BrokerageAgreementDetail["versions"]>[number]>) => ({
      ...REJECTED,
      ownerRejectionReason: null,
      ...version,
      versionNo,
    });
    vi.mocked(getAgreement).mockResolvedValue(
      answered({
        ...DETAIL,
        status: "AWAITING_CONFIRMATION",
        dataVersion: 5,
        viewerIsAssignedSale: true,
        versions: [
          at(1, { status: "OWNER_REJECTED" }),
          at(2, { status: "LAPSED" }),
          at(3, { status: "OWNER_CONFIRMED" }),
          at(4, { status: "AWAITING_OWNER", ownerAnsweredAt: null }),
        ],
      }),
    );
    renderView();

    await screen.findByRole("heading", { level: 1, name: m.title });
    const rows = within(screen.getByRole("region", { name: m.versions })).getAllByRole("listitem") as HTMLElement[];
    expect(within(rows[0] as HTMLElement).getByText("No reason given.")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText(/^No signed agreement recorded by /).textContent).toMatch(/Nov 28, 2026.*10:15/);
    expect(within(rows[2] as HTMLElement).getByText(/^Confirmed online by the owner on /).textContent).toMatch(/Nov 22, 2026.*10:15/);
    expect(within(rows[3] as HTMLElement).getByText(/^The signed agreement may be recorded until /).textContent).toMatch(/Nov 28, 2026.*10:15/);
    expect(screen.queryByRole("button", { name: en.BrokerageAgreement.newDraft.open })).toBeNull();
  });
});

describe("AgreementDetailView, the signed agreement (brokerage-agreement E05-S11, US-2 AC-1, AC-3, UF-1, section 6)", () => {
  const p = en.BrokerageAgreement.paperRecord;
  const n = en.BrokerageAgreement.notSigned;
  const LOCKED = {
    versionNo: 1,
    status: "AWAITING_OWNER",
    startDate: "2027-01-01",
    endDate: "2027-12-31",
    createdAt: "2026-11-20T03:15:00Z",
    sentAt: "2026-11-21T03:15:00Z",
    answerBy: "2026-11-28T03:15:00Z",
  } as const satisfies NonNullable<BrokerageAgreementDetail["versions"]>[number];
  const AWAITING_RECORD: BrokerageAgreementDetail = {
    ...DETAIL,
    status: "AWAITING_CONFIRMATION",
    dataVersion: 2,
    viewerIsAssignedSale: true,
    paperRecordStatement: { version: "brokerage-paper-record-2026-12", text: "I compared the signed paper document with version 1." },
    versions: [LOCKED],
  };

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

  beforeEach(() => {
    for (const call of [getAgreement, listAgreements, recordPaper, recordNotSigned]) vi.mocked(call).mockReset();
  });

  it("detailView_versionAwaitsRecord_signedAgreementRegionAfterVersionList: the assignee's page shows the region with its deadline and both buttons after the list of versions", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(AWAITING_RECORD));
    renderView();

    await screen.findByRole("heading", { level: 1, name: m.title });
    const versions = screen.getByRole("region", { name: m.versions });
    const region = screen.getByRole("region", { name: p.title });
    expect(versions.contains(region)).toBe(false);
    expect(versions.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(region).getByText(/^Record the signed agreement by /).textContent).toMatch(/Nov 28, 2026.*10:15/);
    expect(within(region).getByRole("button", { name: p.open })).toBeTruthy();
    expect(within(region).getByRole("button", { name: n.open })).toBeTruthy();
    expect(getAgreement).toHaveBeenCalledTimes(1);
    for (const call of [listAgreements, recordPaper, recordNotSigned]) expect(call).not.toHaveBeenCalled();
  });

  it("detailView_hiddenWithTheRecordDialogOpen_nothingTypedStays: a page that Next hides while the dialog is open shows again without it, reads the agreement again, and opens it empty (SV-366)", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(AWAITING_RECORD));
    const page = (mode: "visible" | "hidden") => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <Activity mode={mode}>
          <AgreementDetailView agreementId={AGREEMENT_ID} />
        </Activity>
      </NextIntlClientProvider>
    );
    const { rerender } = render(page("visible"));
    fireEvent.click(await screen.findByRole("button", { name: p.open }));
    const number = () => within(screen.getByRole("dialog", { name: p.dialogTitle })).getByLabelText(p.number) as HTMLInputElement;
    fireEvent.change(number(), { target: { value: "HDMG-E2E/001" } });
    expect(number().value).toBe("HDMG-E2E/001");

    rerender(page("hidden"));
    rerender(page("visible"));
    const open = await screen.findByRole("button", { name: p.open });
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(open);
    expect(number().value).toBe("");
    expect(recordPaper).not.toHaveBeenCalled();
  });

  it("detailView_noVersionAwaitsRecord_callCountsUnchanged: without the recording statement, for a reader who is not the assignee, and on a draft, no region and the one read of today", async () => {
    for (const data of [
      { ...AWAITING_RECORD, paperRecordStatement: null },
      { ...AWAITING_RECORD, viewerIsAssignedSale: false },
      DETAIL,
    ]) {
      vi.mocked(getAgreement).mockResolvedValue(answered(data));
      const { unmount } = renderView();

      await screen.findByRole("heading", { level: 1, name: m.title });
      expect(screen.queryByRole("region", { name: p.title })).toBeNull();
      expect(screen.queryByRole("button", { name: p.open })).toBeNull();
      expect(screen.queryByRole("button", { name: n.open })).toBeNull();
      expect(getAgreement).toHaveBeenCalledTimes(1);
      for (const call of [listAgreements, recordPaper, recordNotSigned]) expect(call).not.toHaveBeenCalled();

      unmount();
      vi.mocked(getAgreement).mockReset();
    }
  });

  it("detailView_notSignedRecorded_readsAgain: a recorded \"Owner did not sign\" reads the agreement again, which shows the version's lines and no region", async () => {
    vi.mocked(getAgreement)
      .mockResolvedValueOnce(answered(AWAITING_RECORD))
      .mockResolvedValueOnce(
        answered({
          ...AWAITING_RECORD,
          status: "DRAFTING",
          dataVersion: 3,
          paperRecordStatement: null,
          versions: [
            {
              ...LOCKED,
              status: "OWNER_REJECTED",
              paperRecord: { outcome: "NOT_SIGNED", recordedAt: "2026-11-22T03:15:00Z", notSignedReason: "The rent is too low." },
            },
          ],
        }),
      );
    vi.mocked(recordNotSigned).mockResolvedValueOnce({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: n.open }));
    const dialog = screen.getByRole("dialog", { name: "Owner did not sign version 1" });
    fireEvent.click(within(dialog).getByRole("button", { name: n.submit }));

    expect(await screen.findByText(/^Recorded as not signed by the owner on /)).toBeTruthy();
    expect(vi.mocked(recordNotSigned).mock.calls).toEqual([[AGREEMENT_ID, { expectedDataVersion: 2, versionNo: 1 }]]);
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("region", { name: p.title })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Reason: The rent is too low.")).toBeTruthy();
  });
});

describe("AgreementDetailView, the photo permission (brokerage-agreement US-7, spec section 6, UF-8)", () => {
  const c = en.BrokerageAgreement.photoConsent;
  const ACTIVE: BrokerageAgreementDetail = {
    ...DETAIL,
    status: "ACTIVE",
    dataVersion: 7,
    versions: [{ versionNo: 1, status: "EFFECTIVE", startDate: "2027-01-01", endDate: "2027-12-31" }],
    advertising: { allowed: true, reasonGroups: [], endDate: "2027-12-31", photoConsent: { interior: true, exterior: true } },
    viewerStopActions: ["SUSPEND"],
    viewerMayRecordPhotoConsentWithdrawal: true,
  };
  const RECORD = {
    type: "INTERIOR",
    reportedOn: "2026-12-20",
    channel: "PHONE_CALL",
    source: "The owner called the office.",
    recordedAt: "2026-12-21T03:15:00Z",
  } as const;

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

  beforeEach(() => {
    for (const call of [getAgreement, recordPhotoConsentWithdrawal]) vi.mocked(call).mockReset();
  });

  /** Records an interior withdrawal through the page's section once. */
  async function recordOnce() {
    fireEvent.click(await screen.findByRole("button", { name: c.open }));
    const dialog = screen.getByRole("dialog", { name: c.dialog.title });
    fireEvent.click(within(dialog).getByRole("radio", { name: c.dialog.typeOption.INTERIOR }));
    fireEvent.change(within(dialog).getByLabelText("How the owner said it"), { target: { value: "PHONE_CALL" } });
    fireEvent.change(within(dialog).getByLabelText(c.dialog.source), { target: { value: RECORD.source } });
    fireEvent.click(within(dialog).getByRole("button", { name: c.dialog.submit }));
  }

  it("agreementDetailView_photoWithdrawalRecorded_rereadsSectionAfterTheStops: the section follows the agreement's state; a record reads the agreement again, which shows its line and the photos that are left", async () => {
    vi.mocked(getAgreement)
      .mockResolvedValueOnce(answered(ACTIVE))
      .mockResolvedValueOnce(
        answered({
          ...ACTIVE,
          dataVersion: 8,
          advertising: { ...ACTIVE.advertising, allowed: true, reasonGroups: [], photoConsent: { interior: false, exterior: true } },
          photoConsentWithdrawals: [RECORD],
        }),
      );
    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();

    const section = await screen.findByRole("region", { name: c.heading });
    const stops = screen.getByRole("region", { name: "Agreement state" });
    const versions = screen.getByRole("region", { name: m.versions });
    expect(stops.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.compareDocumentPosition(versions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(section).getByText(c.none)).toBeTruthy();
    expect(getAgreement).toHaveBeenCalledTimes(1);

    await recordOnce();

    expect(
      await screen.findByText("Interior and common areas withdrawn (told by a phone call on 20 Dec 2026). Recorded on 2026-12-21 10:15."),
    ).toBeTruthy();
    expect(screen.getByText("Source: The owner called the office.")).toBeTruthy();
    expect(screen.getByText("Public photos: exterior")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(1);
  });

  it("agreementDetailView_photoWithdrawalOnEnded_dialogClosedRereadSentence: a record refused because the agreement ended closes the dialog, reads the agreement again and says why, and the button is gone", async () => {
    vi.mocked(getAgreement)
      .mockResolvedValueOnce(answered(ACTIVE))
      .mockResolvedValueOnce(
        answered({
          ...ACTIVE,
          status: "TERMINATED",
          dataVersion: 8,
          endedAt: "2026-12-21T03:15:00Z",
          viewerStopActions: [],
          viewerMayRecordPhotoConsentWithdrawal: false,
        }),
      );
    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce({
      ok: false,
      kind: "http",
      status: 409,
      code: "AGREEMENT_ENDED",
      fieldErrors: [],
    });
    renderView();

    await recordOnce();

    expect(await screen.findByText("This agreement has ended.")).toBeTruthy();
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("region", { name: c.heading })).toBeNull();
    expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(1);
  });
});
