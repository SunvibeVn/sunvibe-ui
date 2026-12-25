import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { BrokerageAgreementDetail, BrokerageAgreementSurveyTerms } from "../types";

// The edge only: the agreement calls, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  getAgreement: vi.fn(),
  getSurveyTerms: vi.fn(),
  updateDraft: vi.fn(),
  submitDraft: vi.fn(),
}));

import { getAgreement, getSurveyTerms, submitDraft, updateDraft } from "../services/agreement-api";

import { AgreementDetailView } from "./agreement-detail-view";

const m = en.BrokerageAgreement;
const AGREEMENT_ID = "01JF000000000000000000000A";

const DRAFT_VERSION = {
  versionNo: 1,
  status: "DRAFT",
  startDate: "2027-01-01",
  endDate: "2027-12-31",
  createdAt: "2026-11-20T03:15:00Z",
  advertisingScope: "SUNVIBE_CHANNELS",
  photoConsent: null,
  exteriorPhotoConsent: false,
  terms: { monthlyRent: null, deposit: null, minimumTermMonths: null, paymentPeriodMonths: null, mandatoryFees: null },
} as const satisfies NonNullable<BrokerageAgreementDetail["versions"]>[number];

/** The detail the assigned Sale reads: a drafting agreement with version 1 DRAFT, data version 0. */
const DETAIL: BrokerageAgreementDetail = {
  agreementId: AGREEMENT_ID,
  status: "DRAFTING",
  transactionType: "LONG_TERM_RENT",
  unitId: "01JE000000000000000000000U",
  unitCode: "P101",
  basisLeadId: "01JE2EHEAD0000000000000015",
  createdAt: "2026-11-20T03:15:00Z",
  dataVersion: 0,
  viewerIsAssignedSale: true,
  versions: [DRAFT_VERSION],
};

const answered = (data: BrokerageAgreementDetail): ApiResult<BrokerageAgreementDetail> => ({
  ok: true,
  status: 200,
  replayed: false,
  data,
});
const EMPTY_PROPOSAL: ApiResult<BrokerageAgreementSurveyTerms> = {
  ok: true,
  status: 200,
  replayed: false,
  data: { terms: {}, sources: [] },
};

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <AgreementDetailView agreementId={AGREEMENT_ID} />
    </NextIntlClientProvider>,
  );
}

const editButton = () => screen.queryByRole("button", { name: m.edit.open });
const editForm = () => screen.queryByRole("heading", { name: m.edit.title });

describe("AgreementDetailView, editing the draft (brokerage-agreement E05-S3, S3-D18, UD-3, UD-5)", () => {
  beforeEach(() => {
    vi.mocked(getAgreement).mockReset();
    vi.mocked(getSurveyTerms).mockReset();
    vi.mocked(updateDraft).mockReset();
    vi.mocked(getSurveyTerms).mockResolvedValue(EMPTY_PROPOSAL);
  });

  it("agreementDetailEdit_assignedSaleDraft_editButtonOpensTheForm: the assigned Sale opens the form and the survey reference in place of the draft", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));

    expect(editForm()).toBeTruthy();
    expect(screen.getByRole("region", { name: m.survey.title })).toBeTruthy();
    expect(editButton()).toBeNull();
    expect(screen.queryByText(m.terms.proposed)).toBeNull();
    await waitFor(() => expect(getSurveyTerms).toHaveBeenCalledWith(AGREEMENT_ID));
    expect(getAgreement).toHaveBeenCalledTimes(1);
  });

  it("agreementDetailEdit_firstRead_focusStays: the first read of the page moves no focus", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    renderView();

    await screen.findByRole("button", { name: m.edit.open });
    // The effects of the render that shows the agreement have run.
    await act(async () => undefined);
    expect(document.activeElement).toBe(document.body);
  });

  it("agreementDetailEdit_managerOrNotDraft_noEditButton: a manager, a version past its draft and a cancelled agreement offer no edit", async () => {
    const answers: BrokerageAgreementDetail[] = [
      { ...DETAIL, viewerIsAssignedSale: false },
      { ...DETAIL, versions: [{ ...DRAFT_VERSION, status: "AWAITING_OWNER" }] },
      { ...DETAIL, status: "CANCELLED", versions: [{ ...DRAFT_VERSION, status: "CANCELLED" }] },
    ];
    for (const answer of answers) {
      vi.mocked(getAgreement).mockResolvedValue(answered(answer));
      const { unmount } = renderView();

      await screen.findByRole("heading", { level: 1, name: m.detail.title });
      expect(screen.getByText(m.terms.notAnswered)).toBeTruthy();
      expect(editButton()).toBeNull();

      unmount();
      vi.mocked(getAgreement).mockReset();
    }
  });

  it("agreementDetailEdit_saved_leavesEditModeAndReadsAgain: a saved draft leaves edit mode and reads the agreement once more", async () => {
    vi.mocked(getAgreement).mockResolvedValueOnce(answered(DETAIL));
    vi.mocked(updateDraft).mockResolvedValue({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));

    vi.mocked(getAgreement).mockResolvedValueOnce(
      answered({
        ...DETAIL,
        dataVersion: 1,
        versions: [{ ...DRAFT_VERSION, terms: { ...DRAFT_VERSION.terms, monthlyRent: { amount: 8000000, currency: "VND", unit: "MONTH" } } }],
      }),
    );
    fireEvent.change(screen.getByLabelText(m.edit.monthlyRent), { target: { value: "8000000" } });
    fireEvent.click(screen.getByRole("button", { name: m.edit.save }));

    expect(await screen.findByText("8,000,000 VND per month")).toBeTruthy();
    expect(editForm()).toBeNull();
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(updateDraft).toHaveBeenCalledTimes(1);
    expect(vi.mocked(updateDraft).mock.calls[0]?.[1].expectedDataVersion).toBe(0);
    expect(editButton()).toBeTruthy();
  });

  it("agreementDetailEdit_cancel_leavesEditModeWithoutReading: Cancel leaves edit mode and reads nothing", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    fireEvent.change(screen.getByLabelText(m.edit.monthlyRent), { target: { value: "8000000" } });

    fireEvent.click(screen.getByRole("button", { name: m.edit.cancel }));

    expect(editForm()).toBeNull();
    expect(editButton()).toBeTruthy();
    expect(screen.getByText(m.terms.proposed)).toBeTruthy();
    expect(getAgreement).toHaveBeenCalledTimes(1);
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it("agreementDetailEdit_cancel_focusBackOnEditTheDraft: Cancel gives the focus back to the button that opened the form (SV-313)", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));

    const cancel = screen.getByRole("button", { name: m.edit.cancel });
    cancel.focus();
    fireEvent.click(cancel);

    await waitFor(() => expect(document.activeElement).toBe(editButton()));
  });

  it("agreementDetailEdit_readAgain_focusOnTheTitle: after a save, a Reload and a Try again, whose control is gone, the title of the page read again takes the focus (SV-313)", async () => {
    const title = () => screen.queryByRole("heading", { level: 1, name: m.detail.title });
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    vi.mocked(updateDraft).mockResolvedValueOnce({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    const save = screen.getByRole("button", { name: m.edit.save });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(getAgreement).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(title()).toBeTruthy());
    await waitFor(() => expect(document.activeElement).toBe(title()));

    // A draft changed meanwhile: its Reload fails once, and the page is read by Try again.
    vi.mocked(updateDraft).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    fireEvent.click(screen.getByRole("button", { name: m.edit.save }));
    const reload = await screen.findByRole("button", { name: m.edit.reload });
    vi.mocked(getAgreement).mockResolvedValueOnce({ ok: false, kind: "network" });
    reload.focus();
    fireEvent.click(reload);
    const again = await screen.findByRole("button", { name: m.detail.retry });
    again.focus();
    fireEvent.click(again);
    await waitFor(() => expect(title()).toBeTruthy());
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it("agreementDetailEdit_tryAgainPressedAtOnce_focusOnTheTitle: Try again pressed in the moment it appears, before the passive effects (useEffect) of that render ran, still leads to the title (SV-313)", async () => {
    vi.mocked(getAgreement).mockResolvedValueOnce(answered(DETAIL));
    vi.mocked(updateDraft).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    fireEvent.click(screen.getByRole("button", { name: m.edit.save }));
    const reload = await screen.findByRole("button", { name: m.edit.reload });
    vi.mocked(getAgreement).mockResolvedValueOnce({ ok: false, kind: "network" }).mockResolvedValueOnce(answered(DETAIL));

    // The observer runs right after the commit that shows the button: React runs its passive effects (useEffect) later.
    let pressed = false;
    const observer = new MutationObserver(() => {
      const again = screen.queryByRole("button", { name: m.detail.retry });
      if (again === null || pressed) return;
      pressed = true;
      again.focus();
      again.click();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    try {
      reload.focus();
      fireEvent.click(reload);
      const title = await screen.findByRole("heading", { level: 1, name: m.detail.title });
      expect(pressed).toBe(true);
      await waitFor(() => expect(document.activeElement).toBe(title));
    } finally {
      observer.disconnect();
    }
  });

  it("agreementDetailEdit_readAgainWithoutAgreement_focusOnTheAnswer: a read again that fails, or finds no agreement, gives the focus to what it says (SV-313)", async () => {
    vi.mocked(getAgreement).mockResolvedValueOnce(answered(DETAIL)).mockResolvedValueOnce({ ok: false, kind: "network" });
    vi.mocked(updateDraft).mockResolvedValue({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    fireEvent.click(screen.getByRole("button", { name: m.edit.save }));
    const again = await screen.findByRole("button", { name: m.detail.retry });
    await waitFor(() => expect(document.activeElement?.textContent).toBe(m.detail.loadFailed));

    vi.mocked(getAgreement).mockResolvedValueOnce({ ok: false, kind: "http", status: 404, code: "NOT_FOUND", fieldErrors: [] });
    again.focus();
    fireEvent.click(again);
    // The page holds this sentence alone, so its text is the body's too: compare the element.
    const notFound = (await screen.findByText(m.detail.notFound)).closest("[tabindex='-1']");
    expect(notFound).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(notFound));
  });

  it("agreementDetailEdit_savedWhileHidden_noFocusOnReturn: a save that answers while Next hides the page moves no focus when the page shows again (SV-313)", async () => {
    let answer: (result: ApiResult<undefined>) => void = () => undefined;
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    vi.mocked(updateDraft).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const tree = (mode: "visible" | "hidden") => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <Activity mode={mode}>
          <AgreementDetailView agreementId={AGREEMENT_ID} />
        </Activity>
      </NextIntlClientProvider>
    );
    const view = render(tree("visible"));
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    fireEvent.click(screen.getByRole("button", { name: m.edit.save }));
    await waitFor(() => expect(updateDraft).toHaveBeenCalledTimes(1));

    view.rerender(tree("hidden"));
    await act(async () => answer({ ok: true, status: 204, replayed: false, data: undefined }));
    view.rerender(tree("visible"));

    await screen.findByRole("button", { name: m.edit.open });
    await act(async () => undefined);
    expect(document.activeElement).toBe(document.body);
  });

  it("agreementDetailEdit_hiddenByNext_typedValuesGone: a value typed and not saved is gone once Next hides the page: shown again, the form is closed, and opened it holds the server's value (BR-17)", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    const tree = (mode: "visible" | "hidden") => (
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <Activity mode={mode}>
          <AgreementDetailView agreementId={AGREEMENT_ID} />
        </Activity>
      </NextIntlClientProvider>
    );
    const rent = () => screen.getByLabelText(m.edit.monthlyRent) as HTMLInputElement;
    const view = render(tree("visible"));
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    const read = rent().value;
    fireEvent.change(rent(), { target: { value: "8123456" } });
    expect(rent().value).not.toBe(read);

    view.rerender(tree("hidden"));
    expect(view.container.innerHTML).not.toContain("8123456");
    view.rerender(tree("visible"));

    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    expect(rent().value).toBe(read);
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it("agreementDetailEdit_readAgainWhileElsewhere_focusStays: a person who went on elsewhere while the page was read again keeps their place (SV-313)", async () => {
    let answer: (result: ApiResult<BrokerageAgreementDetail>) => void = () => undefined;
    vi.mocked(getAgreement).mockResolvedValueOnce(answered(DETAIL));
    vi.mocked(updateDraft).mockResolvedValue({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();
    const elsewhere = document.body.appendChild(document.createElement("button"));
    try {
      fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
      vi.mocked(getAgreement).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      fireEvent.click(screen.getByRole("button", { name: m.edit.save }));
      await waitFor(() => expect(getAgreement).toHaveBeenCalledTimes(2));
      elsewhere.focus();

      answer(answered(DETAIL));
      await screen.findByRole("button", { name: m.edit.open });
      await act(async () => undefined);
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });

  it("agreementDetailEdit_otherVersions_keepTheirPanels: in edit mode the other versions keep their read-only content", async () => {
    vi.mocked(getAgreement).mockResolvedValue(
      answered({
        ...DETAIL,
        versions: [
          {
            ...DRAFT_VERSION,
            versionNo: 1,
            status: "OWNER_REJECTED",
            photoConsent: true,
            terms: { ...DRAFT_VERSION.terms, minimumTermMonths: 6 },
          },
          { ...DRAFT_VERSION, versionNo: 2 },
        ],
      }),
    );
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));

    const versions = screen.getByRole("region", { name: m.detail.versions });
    const [first, second] = within(versions)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.closest("li") as HTMLElement);
    expect(within(first as HTMLElement).getByText("Version 1")).toBeTruthy();
    expect(within(first as HTMLElement).getByText("6 months")).toBeTruthy();
    expect(within(first as HTMLElement).getByText(m.terms.yes)).toBeTruthy();
    expect(within(first as HTMLElement).queryByRole("heading", { name: m.edit.title })).toBeNull();
    expect(within(second as HTMLElement).getByText("Version 2")).toBeTruthy();
    expect(within(second as HTMLElement).getByRole("heading", { name: m.edit.title })).toBeTruthy();
    expect(within(second as HTMLElement).queryByText(m.terms.proposed)).toBeNull();
  });
});

describe("AgreementDetailView, sending the draft to the owner (brokerage-agreement E05-S4, S4-D14, UF-3)", () => {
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
    vi.mocked(getAgreement).mockReset();
    vi.mocked(getSurveyTerms).mockReset();
    vi.mocked(submitDraft).mockReset();
    vi.mocked(getSurveyTerms).mockResolvedValue(EMPTY_PROPOSAL);
  });

  const sendButton = () => screen.queryByRole("button", { name: m.send.open });

  it("agreementDetailEdit_canEditDraft_sendButtonOpensTheDialog: the assigned Sale opens the dialog beside Edit the draft; Send posts the page's data version, and a 204 closes it and reads the agreement again", async () => {
    vi.mocked(getAgreement).mockResolvedValueOnce(answered({ ...DETAIL, dataVersion: 3 }));
    vi.mocked(submitDraft).mockResolvedValue({ ok: true, status: 204, replayed: false, data: undefined });
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: m.send.open }));
    const dialog = screen.getByRole("dialog", { name: m.send.title });
    expect(within(dialog).getByText(/^Version 1 is locked to be signed on paper with the owner of this unit\./)).toBeTruthy();
    expect(editButton()).toBeTruthy();

    vi.mocked(getAgreement).mockResolvedValueOnce(
      answered({
        ...DETAIL,
        status: "AWAITING_CONFIRMATION",
        dataVersion: 4,
        versions: [{ ...DRAFT_VERSION, status: "AWAITING_OWNER", sentAt: "2026-11-21T03:15:00Z" }],
      }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: m.send.submit }));

    expect(await screen.findByText("Awaiting confirmation")).toBeTruthy();
    expect(submitDraft).toHaveBeenCalledTimes(1);
    expect(vi.mocked(submitDraft).mock.calls[0]?.slice(0, 2)).toEqual([AGREEMENT_ID, { expectedDataVersion: 3 }]);
    expect(getAgreement).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(/^Locked for signing: /)).toBeTruthy();
    expect(sendButton()).toBeNull();
    expect(editButton()).toBeNull();
  });

  it("agreementDetailEdit_formOpenOrCannotEdit_noSendButton: no Lock for signing while the form is open, nor for a manager, a version past its draft or a cancelled agreement", async () => {
    vi.mocked(getAgreement).mockResolvedValue(answered(DETAIL));
    const { unmount } = renderView();

    expect(await screen.findByRole("button", { name: m.send.open })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: m.edit.open }));
    expect(editForm()).toBeTruthy();
    expect(sendButton()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: m.edit.cancel }));
    expect(sendButton()).toBeTruthy();
    unmount();
    vi.mocked(getAgreement).mockReset();

    for (const answer of [
      { ...DETAIL, viewerIsAssignedSale: false },
      { ...DETAIL, versions: [{ ...DRAFT_VERSION, status: "AWAITING_OWNER" as const }] },
      { ...DETAIL, status: "CANCELLED" as const, versions: [{ ...DRAFT_VERSION, status: "CANCELLED" as const }] },
    ]) {
      vi.mocked(getAgreement).mockResolvedValue(answered(answer));
      const view = renderView();

      await screen.findByRole("heading", { level: 1, name: m.detail.title });
      expect(sendButton()).toBeNull();

      view.unmount();
      vi.mocked(getAgreement).mockReset();
    }
    expect(submitDraft).not.toHaveBeenCalled();
  });
});
