import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { type Mock, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { BrokerageAgreementDetail, BrokerageAgreementVersion } from "../types";

// The edge only: the reads of the page and the twelve commands it can send, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../services/agreement-api")>();
  return Object.fromEntries(Object.keys(real).map((name) => [name, vi.fn()]));
});

import * as api from "../services/agreement-api";

import { AgreementDetailView } from "./agreement-detail-view";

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

const m = en.BrokerageAgreement;
const AGREEMENT_ID = "01JF000000000000000000000A";
const UNKNOWN = "We could not tell whether the change was saved. The page has been reloaded: check it before you try again.";
const UNREAD = "We could not tell whether the change was saved, and the page could not be reloaded. Reload it before you try again.";
const BUSY = "The server could not take this request just now. Wait 5 seconds, then try again.";

const VERSION: BrokerageAgreementVersion = {
  versionNo: 1,
  status: "DRAFT",
  startDate: "2027-01-01",
  endDate: "2027-12-31",
  createdAt: "2026-11-20T03:15:00Z",
  advertisingScope: "SUNVIBE_CHANNELS",
  photoConsent: null,
  exteriorPhotoConsent: false,
  terms: { monthlyRent: null, deposit: null, minimumTermMonths: null, paymentPeriodMonths: null, mandatoryFees: null },
};
const DRAFTING: BrokerageAgreementDetail = {
  agreementId: AGREEMENT_ID,
  status: "DRAFTING",
  transactionType: "LONG_TERM_RENT",
  unitId: "01JE000000000000000000000U",
  unitCode: "P101",
  basisLeadId: "01JE2EHEAD0000000000000015",
  createdAt: "2026-11-20T03:15:00Z",
  dataVersion: 7,
  viewerIsAssignedSale: true,
  versions: [VERSION],
  viewerStopActions: ["CANCEL"],
};
const CANCELLED: BrokerageAgreementDetail = {
  ...DRAFTING,
  status: "CANCELLED",
  dataVersion: 8,
  versions: [{ ...VERSION, status: "CANCELLED" }],
  viewerStopActions: [],
};
const LOCKED: BrokerageAgreementDetail = {
  ...DRAFTING,
  status: "AWAITING_CONFIRMATION",
  dataVersion: 8,
  versions: [{ ...VERSION, status: "AWAITING_OWNER", sentAt: "2026-11-21T03:15:00Z", answerBy: "2026-11-28T03:15:00Z" }],
  paperRecordStatement: { version: "brokerage-paper-record-2026-12", text: "I compared the signed paper document with version 1." },
  viewerStopActions: [],
};
const NOT_SIGNED: BrokerageAgreementDetail = {
  ...DRAFTING,
  dataVersion: 9,
  versions: [{ ...VERSION, status: "OWNER_REJECTED", paperRecord: { outcome: "NOT_SIGNED", recordedAt: "2026-11-22T03:15:00Z" } }],
  viewerStopActions: [],
};
const SIGNED: BrokerageAgreementDetail = {
  ...LOCKED,
  dataVersion: 9,
  paperRecordStatement: null,
  versions: [
    {
      ...VERSION,
      status: "OWNER_CONFIRMED",
      sentAt: "2026-11-21T03:15:00Z",
      activateBy: "2026-12-06T03:15:00Z",
      paperRecord: {
        outcome: "SIGNED",
        recordedAt: "2026-11-22T03:15:00Z",
        documentType: "CONTRACT",
        documentNumber: "HDMG-2026/014",
        signedOn: "2026-11-21",
        ownerSignatoryName: "Tran Thi B",
        sunvibeSignatoryName: "Nguyen Van A",
        sunvibeSignatoryTitle: "Director",
      },
    },
  ],
};
const TO_ACTIVATE: BrokerageAgreementDetail = {
  ...SIGNED,
  viewerIsAssignedSale: false,
  viewerMayDecideActivation: true,
  activationStatement: { version: "brokerage-activation-2026-12", text: "I looked at the original signed document." },
};
const ACTIVE: BrokerageAgreementDetail = {
  ...DRAFTING,
  status: "ACTIVE",
  dataVersion: 10,
  viewerIsAssignedSale: false,
  versions: [{ ...VERSION, status: "EFFECTIVE" }],
  viewerStopActions: ["SUSPEND", "TERMINATE_OWNER_WITHDREW", "TERMINATE_SUNVIBE"],
  viewerMayRecordPhotoConsentWithdrawal: true,
  photoConsentWithdrawals: [],
};
const SUSPENDED: BrokerageAgreementDetail = {
  ...ACTIVE,
  status: "SUSPENDED",
  dataVersion: 11,
  suspensions: [{ reasonType: "COMPLAINT", note: null, suspendedAt: "2026-12-01T03:00:00Z", releasedAt: null, releaseReason: null }],
  viewerStopActions: ["RELEASE_SUSPENSION"],
};
const TERMINATED: BrokerageAgreementDetail = { ...ACTIVE, status: "TERMINATED", dataVersion: 11, viewerStopActions: [] };
const WITHDRAWN: BrokerageAgreementDetail = {
  ...ACTIVE,
  dataVersion: 11,
  photoConsentWithdrawals: [
    { type: "INTERIOR", reportedOn: "2026-12-01", channel: "PHONE_CALL", source: "Called the Sale.", recordedAt: "2026-12-02T03:00:00Z" },
  ],
};

const answered = (data: BrokerageAgreementDetail): ApiResult<BrokerageAgreementDetail> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string, more: { correlationId?: string; retryAfterSeconds?: number } = {}) => ({
  ok: false as const,
  kind: "http" as const,
  status,
  code,
  fieldErrors: [],
  ...more,
});

const dialog = () => within(screen.getByRole("dialog"));
const press = (scope: { getByRole: typeof screen.getByRole }, name: string) => fireEvent.click(scope.getByRole("button", { name }));
const field = (scope: { getByLabelText: typeof screen.getByLabelText }, label: string | RegExp) =>
  scope.getByLabelText(label) as HTMLInputElement;
const type = (scope: { getByLabelText: typeof screen.getByLabelText }, label: string | RegExp, value: string) =>
  fireEvent.change(field(scope, label), { target: { value } });

/** The values of the paper record the test types; the box of the version is the only checkbox of the dialog. */
const PAPER = [
  [m.paperRecord.number, "HDMG-2026/014"],
  [m.paperRecord.signedOn, "2026-11-21"],
  [m.paperRecord.ownerSignatoryName, "Tran Thi B"],
  [m.paperRecord.sunvibeSignatoryName, "Nguyen Van A"],
  [m.paperRecord.sunvibeSignatoryTitle, "Director"],
] as const;

type Command = {
  name: string;
  /** The page before the command, and as it reads once the command was stored. */
  before: BrokerageAgreementDetail;
  stored: BrokerageAgreementDetail;
  call: Mock;
  /** Opens the form and fills it. */
  fill: () => void;
  submit: () => HTMLButtonElement;
  /** What was typed is still in the form. */
  kept: () => void;
  /** Leaves the form without sending; absent for the two forms that stand on the page and cannot be closed. */
  leave?: () => void;
};
const button = (scope: { getByRole: typeof screen.getByRole }, name: string) => scope.getByRole("button", { name }) as HTMLButtonElement;
const leaveDialog = () => fireEvent.click(dialog().getByRole("button", { name: /^(Keep it|Keep editing|Cancel)$/ }));
const mock = (name: keyof typeof api) => api[name] as unknown as Mock;

const COMMANDS: Command[] = [
  {
    name: "suspend",
    before: ACTIVE,
    stored: SUSPENDED,
    call: mock("suspendAgreement"),
    fill: () => {
      press(screen, m.stop.actions.suspend);
      type(dialog(), m.stop.suspendDialog.reason, "COMPLAINT");
      type(dialog(), /^Note/, "A different price.");
    },
    submit: () => button(dialog(), m.stop.suspendDialog.submit),
    kept: () => expect(field(dialog(), /^Note/).value).toBe("A different price."),
    leave: leaveDialog,
  },
  {
    name: "release",
    before: SUSPENDED,
    stored: ACTIVE,
    call: mock("releaseAgreementSuspension"),
    fill: () => {
      press(screen, m.stop.actions.release);
      type(dialog(), m.stop.releaseDialog.reason, "Settled.");
    },
    submit: () => button(dialog(), m.stop.releaseDialog.submit),
    kept: () => expect(field(dialog(), m.stop.releaseDialog.reason).value).toBe("Settled."),
    leave: leaveDialog,
  },
  {
    name: "terminate",
    before: ACTIVE,
    stored: TERMINATED,
    call: mock("terminateAgreement"),
    fill: () => {
      press(screen, m.stop.actions.terminate);
      fireEvent.click(dialog().getAllByRole("radio")[1] as HTMLElement);
      type(dialog(), m.stop.terminateDialog.sunvibeNote, "The papers do not match.");
    },
    submit: () => button(dialog(), m.stop.terminateDialog.submit),
    kept: () => expect(field(dialog(), m.stop.terminateDialog.sunvibeNote).value).toBe("The papers do not match."),
    leave: leaveDialog,
  },
  {
    name: "cancel",
    before: DRAFTING,
    stored: CANCELLED,
    call: mock("cancelAgreement"),
    fill: () => press(screen, m.stop.actions.cancel),
    submit: () => button(dialog(), m.stop.cancelDialog.submit),
    kept: () => expect(screen.getByRole("dialog")).toBeTruthy(),
    leave: leaveDialog,
  },
  {
    name: "photo withdrawal",
    before: ACTIVE,
    stored: WITHDRAWN,
    call: mock("recordPhotoConsentWithdrawal"),
    fill: () => {
      press(screen, m.photoConsent.open);
      fireEvent.click(dialog().getByRole("radio", { name: m.photoConsent.dialog.typeOption.INTERIOR }));
      type(dialog(), m.stop.terminateDialog.reportedOn, "2026-12-01");
      type(dialog(), m.stop.terminateDialog.channel, "PHONE_CALL");
      type(dialog(), m.photoConsent.dialog.source, "Called the Sale.");
    },
    submit: () => button(dialog(), m.photoConsent.dialog.submit),
    kept: () => expect(field(dialog(), m.photoConsent.dialog.source).value).toBe("Called the Sale."),
    leave: leaveDialog,
  },
  {
    name: "not signed",
    before: LOCKED,
    stored: NOT_SIGNED,
    call: mock("recordNotSigned"),
    fill: () => {
      press(screen, m.notSigned.open);
      type(dialog(), /^Reason/, "The rent is too low.");
    },
    submit: () => button(dialog(), m.notSigned.submit),
    kept: () => expect(field(dialog(), /^Reason/).value).toBe("The rent is too low."),
    leave: leaveDialog,
  },
  {
    name: "paper record",
    before: LOCKED,
    stored: SIGNED,
    call: mock("recordPaper"),
    fill: () => {
      press(screen, m.paperRecord.open);
      fireEvent.click(dialog().getByRole("radio", { name: m.paperRecord.CONTRACT }));
      for (const [label, value] of PAPER) type(dialog(), label, value);
      fireEvent.click(dialog().getByRole("checkbox"));
    },
    submit: () => button(dialog(), m.paperRecord.submit),
    kept: () => {
      for (const [label, value] of PAPER) expect(field(dialog(), label).value).toBe(value);
      expect((dialog().getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    },
    leave: leaveDialog,
  },
  {
    name: "lock for signing",
    before: DRAFTING,
    stored: LOCKED,
    call: mock("submitDraft"),
    fill: () => press(screen, m.send.open),
    submit: () => button(dialog(), m.send.submit),
    kept: () => expect(screen.getByRole("dialog")).toBeTruthy(),
    leave: leaveDialog,
  },
  {
    name: "open a new draft",
    before: NOT_SIGNED,
    stored: { ...DRAFTING, dataVersion: 10 },
    call: mock("openDraft"),
    fill: () => undefined,
    submit: () => button(screen, m.newDraft.open),
    kept: () => expect(screen.getByText(m.newDraft.notice)).toBeTruthy(),
  },
  {
    name: "edit the draft",
    before: DRAFTING,
    stored: CANCELLED,
    call: mock("updateDraft"),
    fill: () => {
      press(screen, m.edit.open);
      type(screen, m.edit.monthlyRent, "8000000");
    },
    submit: () => button(screen, m.edit.save),
    kept: () => expect(field(screen, m.edit.monthlyRent).value).toBe("8000000"),
    leave: () => press(screen, m.edit.cancel),
  },
  {
    name: "activate",
    before: TO_ACTIVATE,
    stored: ACTIVE,
    call: mock("activate"),
    fill: () => {
      type(screen, m.activation.calledAt, "2026-11-23T09:30");
      fireEvent.click(screen.getByRole("checkbox", { name: m.activation.statementBox }));
    },
    submit: () => button(screen, m.activation.activate),
    kept: () => expect(field(screen, m.activation.calledAt).value).toBe("2026-11-23T09:30"),
  },
  {
    name: "refuse activation",
    before: TO_ACTIVATE,
    stored: NOT_SIGNED,
    call: mock("refuseActivation"),
    fill: () => {
      press(screen, m.activation.refuse);
      fireEvent.click(dialog().getByRole("radio", { name: m.activation.refusal.RECORD_WRONG }));
      type(dialog(), /^Note/, "The date differs.");
    },
    submit: () => button(dialog(), m.activation.refusal.submit),
    kept: () => expect(field(dialog(), /^Note/).value).toBe("The date differs."),
    leave: leaveDialog,
  },
];

const page = (mode: "visible" | "hidden" = "visible") => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <Activity mode={mode}>
      <AgreementDetailView agreementId={AGREEMENT_ID} />
    </Activity>
  </NextIntlClientProvider>
);

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

/** Opens the page and sends the command once. */
async function sendOnce(command: Command) {
  vi.mocked(api.getAgreement).mockResolvedValueOnce(answered(command.before));
  const view = render(page());
  await screen.findByRole("heading", { level: 1, name: m.detail.title });
  command.fill();
  fireEvent.click(command.submit());
  return { show: (mode: "visible" | "hidden") => view.rerender(page(mode)) };
}

const NETWORK = { ok: false, kind: "network" } as const;
const LOST: [string, () => Promise<unknown>][] = [
  ["no answer", () => Promise.resolve({ ok: false, kind: "network" })],
  ["a call that throws", () => Promise.reject(new TypeError("lost"))],
  ["a server error", () => Promise.resolve(http(500, "INTERNAL_ERROR", { correlationId: "c-500" }))],
];

describe("AgreementDetailView, a command whose outcome is not known (SV-523, S9b-D15)", () => {
  beforeEach(() => {
    for (const call of Object.values(api)) (call as unknown as Mock).mockReset();
    vi.mocked(api.getSurveyTerms).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { terms: {}, sources: [] } });
  });

  describe.each(COMMANDS)("$name", (command) => {
    it("busy: says how long to wait, keeps the form and reads nothing", async () => {
      command.call.mockResolvedValue(http(503, "CHANGE_IN_PROGRESS", { retryAfterSeconds: 5 }));
      await sendOnce(command);

      expect(await screen.findByText(BUSY)).toBeTruthy();
      command.kept();
      expect(api.getAgreement).toHaveBeenCalledTimes(1);
      expect(command.submit().disabled).toBe(false);
    });

    it.each(LOST)("%s: reads the page again, keeps what was typed, and may be sent again", async (kind, answer) => {
      command.call.mockImplementation(answer);
      vi.mocked(api.getAgreement).mockResolvedValue(answered(command.before));
      await sendOnce(command);

      const message = await screen.findByText(UNKNOWN);
      await waitFor(() => expect(message.closest('[tabindex="-1"]')).toBe(document.activeElement));
      expect(screen.queryByText("Support code: c-500") !== null).toBe(kind === "a server error");
      expect(api.getAgreement).toHaveBeenCalledTimes(2);
      command.kept();
      await waitFor(() => expect(command.submit().disabled).toBe(false));

      fireEvent.click(command.submit());
      await waitFor(() => expect(command.call).toHaveBeenCalledTimes(2));
      expect(command.call.mock.calls[1]).toEqual(command.call.mock.calls[0]);
      await waitFor(() => expect(api.getAgreement).toHaveBeenCalledTimes(3));
    });

    it("unknown, then stored: the form goes and the page says to check it", async () => {
      command.call.mockResolvedValue({ ok: false, kind: "network" });
      vi.mocked(api.getAgreement).mockResolvedValue(answered(command.stored));
      await sendOnce(command);

      const message = await screen.findByText(UNKNOWN);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(message.closest('[tabindex="-1"]')).toBe(document.activeElement));
      expect(screen.getAllByText(UNKNOWN)).toHaveLength(1);
      expect(command.call).toHaveBeenCalledTimes(1);
      expect(api.getAgreement).toHaveBeenCalledTimes(2);
    });

    it("unknown, and the page cannot be read: nothing goes again until Reload has read it", async () => {
      command.call.mockResolvedValue({ ok: false, kind: "network" });
      vi.mocked(api.getAgreement).mockResolvedValue({ ok: false, kind: "network" });
      await sendOnce(command);

      expect(await screen.findByText(UNREAD)).toBeTruthy();
      command.kept();
      expect(command.submit().disabled).toBe(true);

      // While it reads the button says so; a read that fails again gives a new alert, which is read out.
      const alert = screen.getByRole("alert");
      const reading = deferred<ApiResult<BrokerageAgreementDetail>>();
      vi.mocked(api.getAgreement).mockReturnValueOnce(reading.promise);
      press(screen, "Reload");
      await waitFor(() => expect(button(screen, "Reload").disabled).toBe(true));
      expect(api.getAgreement).toHaveBeenCalledTimes(3);
      await act(async () => reading.resolve(NETWORK));
      await waitFor(() => expect(button(screen, "Reload").disabled).toBe(false));
      expect(screen.getByRole("alert")).not.toBe(alert);
      expect(screen.getByText(UNREAD)).toBeTruthy();
      expect(command.submit().disabled).toBe(true);

      vi.mocked(api.getAgreement).mockResolvedValue(answered(command.before));
      press(screen, "Reload");
      expect(await screen.findByText(UNKNOWN)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
      command.kept();
      await waitFor(() => expect(command.submit().disabled).toBe(false));
      expect(command.call).toHaveBeenCalledTimes(1);
    });

    it.runIf(command.leave !== undefined)("left while the page cannot be read: the page is read before anything can be opened again, and says it", async () => {
      command.call.mockResolvedValue(NETWORK);
      vi.mocked(api.getAgreement).mockResolvedValue(NETWORK);
      await sendOnce(command);
      await screen.findByText(UNREAD);

      command.leave?.();
      expect(await screen.findByText(m.detail.loadFailed)).toBeTruthy();
      expect(api.getAgreement).toHaveBeenCalledTimes(3);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getAllByRole("button")).toHaveLength(1);

      vi.mocked(api.getAgreement).mockResolvedValue(answered(command.before));
      press(screen, m.detail.retry);
      expect(await screen.findByText(UNKNOWN)).toBeTruthy();
      expect(command.call).toHaveBeenCalledTimes(1);
    });

    it("a session that ended: the request was refused, so the page keeps saying that it was not saved", async () => {
      command.call.mockResolvedValue({ ok: false, kind: "signed-out" });
      await sendOnce(command);

      await waitFor(() => expect(command.submit().disabled).toBe(false));
      expect(screen.getByRole("alert").textContent).toMatch(/could not be (saved|recorded|locked|opened)|was not saved/);
      command.kept();
      expect(api.getAgreement).toHaveBeenCalledTimes(1);
    });
  });
});

describe("AgreementDetailView, what a read after an unknown outcome changes (SV-523)", () => {
  beforeEach(() => {
    for (const call of Object.values(api)) (call as unknown as Mock).mockReset();
    vi.mocked(api.getSurveyTerms).mockResolvedValue({ ok: true, status: 200, replayed: false, data: { terms: {}, sources: [] } });
  });
  const of = (name: string) => COMMANDS.find((command) => command.name === name) as Command;

  it("unsure_draftWithAnotherVersion_saveWaits: a draft stored by this save, or changed by somebody else, says both and cannot be saved over", async () => {
    const edit = of("edit the draft");
    edit.call.mockResolvedValue({ ok: false, kind: "network" });
    vi.mocked(api.getAgreement).mockResolvedValue(answered({ ...DRAFTING, dataVersion: 8 }));
    await sendOnce(edit);

    expect(await screen.findByText(m.edit.errors.stale)).toBeTruthy();
    expect(screen.getByText(UNKNOWN)).toBeTruthy();
    edit.kept();
    expect(edit.submit().disabled).toBe(true);

    press(screen, m.edit.reload);
    expect(await screen.findByRole("button", { name: m.edit.open })).toBeTruthy();
    expect(edit.call).toHaveBeenCalledTimes(1);
  });

  it.each(COMMANDS.filter(({ name }) => name !== "edit the draft" && name !== "photo withdrawal"))(
    "unsure_agreementChangedMeanwhile_formGoes: $name is not sent again on an agreement the person has not seen",
    async (command) => {
      command.call.mockResolvedValue(NETWORK);
      vi.mocked(api.getAgreement).mockResolvedValue(answered({ ...command.before, dataVersion: 99 }));
      await sendOnce(command);

      const message = await screen.findByText(UNKNOWN);
      await waitFor(() => expect(message.closest('[tabindex="-1"]')).toBe(document.activeElement));
      expect(screen.getAllByText(UNKNOWN)).toHaveLength(1);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(command.call).toHaveBeenCalledTimes(1);
    },
  );

  it("unsure_lockDialogGoes_focusOnTheNotice: the focus goes to the sentence that says why, not back to the button that opened the dialog", async () => {
    const lock = of("lock for signing");
    lock.call.mockResolvedValue(NETWORK);
    vi.mocked(api.getAgreement).mockResolvedValueOnce(answered(DRAFTING)).mockResolvedValue(answered({ ...DRAFTING, dataVersion: 8 }));
    render(page());
    const opener = await screen.findByRole("button", { name: m.send.open });
    opener.focus();
    lock.fill();
    fireEvent.click(lock.submit());

    const message = await screen.findByText(UNKNOWN);
    await act(async () => undefined);
    expect(message.closest('[tabindex="-1"]')).toBe(document.activeElement);
  });

  it.each([
    ["a source that ends with a no-break space", "Called the Sale.\u00a0", "Called the Sale.\u00a0", undefined],
    ["an older equal record that the list no longer shows", "Called the Sale.", "Called the Sale.", "2026-11-02T03:00:00Z"],
  ])("unsure_withdrawalStored_recognised: %s", async (_row, typed, stored, earlier) => {
    const [record] = WITHDRAWN.photoConsentWithdrawals ?? [];
    const line = { ...record, source: stored } as NonNullable<typeof record>;
    const photo = of("photo withdrawal");
    const before = earlier === undefined ? ACTIVE : { ...ACTIVE, photoConsentWithdrawals: [{ ...line, recordedAt: earlier }] };
    photo.call.mockResolvedValue(NETWORK);
    vi.mocked(api.getAgreement).mockResolvedValue(answered({ ...WITHDRAWN, photoConsentWithdrawals: [line] }));
    await sendOnce({ ...photo, before, fill: () => (photo.fill(), type(dialog(), m.photoConsent.dialog.source, typed)) });

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("unsure_escapeWhileUnread_noSecondWithdrawal: Esc over a page that was not read leaves no button to record on", async () => {
    const photo = of("photo withdrawal");
    photo.call.mockResolvedValue(NETWORK);
    vi.mocked(api.getAgreement).mockResolvedValue(NETWORK);
    await sendOnce(photo);
    await screen.findByText(UNREAD);

    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(await screen.findByText(m.detail.loadFailed)).toBeTruthy();
    expect(screen.queryByRole("button", { name: m.photoConsent.open })).toBeNull();
  });

  it("unsure_leftDuringReload_lateReadDropped: the read of the page wins over the one the closed form had asked for", async () => {
    const suspend = of("suspend");
    suspend.call.mockResolvedValue(NETWORK);
    vi.mocked(api.getAgreement).mockResolvedValue(NETWORK);
    await sendOnce(suspend);
    await screen.findByText(UNREAD);

    const late = deferred<ApiResult<BrokerageAgreementDetail>>();
    vi.mocked(api.getAgreement).mockReturnValueOnce(late.promise).mockResolvedValue(answered(SUSPENDED));
    press(screen, "Reload");
    await waitFor(() => expect(button(screen, "Reload").disabled).toBe(true));
    suspend.leave?.();
    expect(await screen.findByRole("button", { name: m.stop.actions.release })).toBeTruthy();
    await act(async () => late.resolve(answered(ACTIVE)));

    expect(screen.getByRole("button", { name: m.stop.actions.release })).toBeTruthy();
    expect(screen.getByText(UNKNOWN)).toBeTruthy();
  });

  it("unsure_answerAfterHidden_nothingRead: a route that Next hid while the command ran reads and keeps nothing of the agreement (BR-17)", async () => {
    const suspend = of("suspend");
    const answer = deferred<unknown>();
    suspend.call.mockReturnValue(answer.promise);
    vi.mocked(api.getAgreement).mockResolvedValue(answered(ACTIVE));
    const { show } = await sendOnce(suspend);

    show("hidden");
    await act(async () => answer.resolve(NETWORK));
    expect(api.getAgreement).toHaveBeenCalledTimes(1);

    vi.mocked(api.getAgreement).mockReturnValue(new Promise(() => undefined));
    show("visible");
    expect(screen.getByText(m.detail.loading)).toBeTruthy();
  });

  it("unsure_backBeforeTheAnswer_pageSaysIt: the form is gone when the answer is lost and the page cannot be read, so the page says it", async () => {
    const suspend = of("suspend");
    const answer = deferred<unknown>();
    suspend.call.mockReturnValue(answer.promise);
    vi.mocked(api.getAgreement).mockResolvedValue(answered(ACTIVE));
    const { show } = await sendOnce(suspend);
    show("hidden");
    show("visible");
    await screen.findByRole("button", { name: m.stop.actions.suspend });

    vi.mocked(api.getAgreement).mockResolvedValue(NETWORK);
    await act(async () => answer.resolve(NETWORK));
    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
  });

  it("unsure_olderReadAnswersLast_dropped: the first read of a page shown again does not take back what was read after the command", async () => {
    const suspend = of("suspend");
    const answer = deferred<unknown>();
    suspend.call.mockReturnValue(answer.promise);
    const late = deferred<ApiResult<BrokerageAgreementDetail>>();
    const { show } = await sendOnce(suspend);
    vi.mocked(api.getAgreement).mockReturnValueOnce(late.promise).mockResolvedValue(answered(SUSPENDED));
    show("hidden");
    show("visible");
    await act(async () => answer.resolve(NETWORK));
    expect(await screen.findByRole("button", { name: m.stop.actions.release })).toBeTruthy();

    await act(async () => late.resolve(answered(ACTIVE)));
    expect(screen.getByRole("button", { name: m.stop.actions.release })).toBeTruthy();
  });

  it("unsure_recordReadByAnotherCommand_recognised: Reload compares with the page as it was when the withdrawal was sent", async () => {
    const photo = of("photo withdrawal");
    const save = deferred<unknown>();
    mock("updateDraft").mockReturnValue(save.promise);
    photo.call.mockResolvedValue(NETWORK);
    const mine = { ...DRAFTING, viewerMayRecordPhotoConsentWithdrawal: true, photoConsentWithdrawals: [] };
    const stored = { ...mine, photoConsentWithdrawals: WITHDRAWN.photoConsentWithdrawals };
    const overtaken = deferred<ApiResult<BrokerageAgreementDetail>>();
    vi.mocked(api.getAgreement).mockResolvedValueOnce(answered(mine)).mockReturnValueOnce(overtaken.promise).mockResolvedValue(answered(stored));
    render(page());
    fireEvent.click(await screen.findByRole("button", { name: m.edit.open }));
    press(screen, m.edit.save);
    photo.fill();
    fireEvent.click(photo.submit());
    await waitFor(() => expect(api.getAgreement).toHaveBeenCalledTimes(2));

    // The save is lost too: its read overtakes the one of the withdrawal, and the page shows the record behind the dialog.
    await act(async () => save.resolve(NETWORK));
    await act(async () => overtaken.resolve(answered(stored)));
    // A read that fails again says so in the dialog only: the page behind it claims nothing.
    vi.mocked(api.getAgreement).mockResolvedValueOnce(NETWORK);
    fireEvent.click(await within(screen.getByRole("dialog")).findByRole("button", { name: "Reload" }));
    await waitFor(() => expect(api.getAgreement).toHaveBeenCalledTimes(4));
    await act(async () => undefined);
    expect(within(screen.getByRole("dialog")).getByText(UNREAD)).toBeTruthy();
    // The one sentence is the edit form's own.
    expect(screen.getAllByText(UNKNOWN)).toHaveLength(1);
    fireEvent.click(await within(screen.getByRole("dialog")).findByRole("button", { name: "Reload" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(photo.call).toHaveBeenCalledTimes(1);
  });

  it("unsure_changeBehindTheDialog_tickGone: a statement ticked before the agreement changed does not stand for what it says now", async () => {
    const photo = of("photo withdrawal");
    const activate = of("activate");
    const [record] = WITHDRAWN.photoConsentWithdrawals ?? [];
    const before = { ...TO_ACTIVATE, viewerMayRecordPhotoConsentWithdrawal: true, photoConsentWithdrawals: [] };
    const other = { ...record, type: "EXTERIOR" } as NonNullable<typeof record>;
    photo.call.mockResolvedValue(NETWORK);
    vi.mocked(api.getAgreement).mockResolvedValue(answered({ ...before, dataVersion: 10, photoConsentWithdrawals: [other] }));
    await sendOnce({ ...photo, before, fill: () => (activate.fill(), photo.fill()) });

    await screen.findByText(UNKNOWN);
    photo.kept();
    expect((screen.getByRole("checkbox", { name: m.activation.statementBox }) as HTMLInputElement).checked).toBe(false);
  });

  it("unsure_hiddenDuringTheRead_lateReadDropped: its answer does not bring the agreement back into a hidden route", async () => {
    const suspend = of("suspend");
    suspend.call.mockResolvedValue(NETWORK);
    const late = deferred<ApiResult<BrokerageAgreementDetail>>();
    vi.mocked(api.getAgreement).mockReturnValue(late.promise);
    const { show } = await sendOnce(suspend);
    await waitFor(() => expect(api.getAgreement).toHaveBeenCalledTimes(2));

    show("hidden");
    await act(async () => late.resolve(answered(SUSPENDED)));
    vi.mocked(api.getAgreement).mockReturnValue(new Promise(() => undefined));
    show("visible");
    expect(screen.getByText(m.detail.loading)).toBeTruthy();
  });

  it("unsure_anotherWithdrawalMeanwhile_formStays: a record that is not the one sent does not close the form", async () => {
    const photo = of("photo withdrawal");
    photo.call.mockResolvedValue({ ok: false, kind: "network" });
    const [record] = WITHDRAWN.photoConsentWithdrawals ?? [];
    vi.mocked(api.getAgreement).mockResolvedValue(
      answered({ ...WITHDRAWN, photoConsentWithdrawals: [{ ...record, type: "EXTERIOR" } as NonNullable<typeof record>] }),
    );
    await sendOnce(photo);

    expect(await screen.findByText(UNKNOWN)).toBeTruthy();
    photo.kept();
  });

  it("unsure_agreementGone_pageSaysSo: a page that is no longer available replaces the form", async () => {
    const suspend = of("suspend");
    suspend.call.mockResolvedValue({ ok: false, kind: "network" });
    vi.mocked(api.getAgreement).mockResolvedValue(http(404, "NOT_FOUND"));
    await sendOnce(suspend);

    expect(await screen.findByText(m.detail.notFound)).toBeTruthy();
    expect(screen.getByText(UNKNOWN)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
