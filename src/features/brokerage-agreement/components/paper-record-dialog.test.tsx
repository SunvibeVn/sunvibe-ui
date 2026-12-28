import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// The edge only: the list, the detail and the record calls, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  getAgreement: vi.fn(),
  listAgreements: vi.fn(),
  recordPaper: vi.fn(),
}));

import { PAPER_CANDIDATES_QUERY, type PaperRecordPart, paperRecordPart } from "../lib/paper-record-model";
import { getAgreement, listAgreements, recordPaper } from "../services/agreement-api";
import type { BrokerageAgreementDetail, BrokerageAgreementListItem, BrokerageAgreementPage } from "../types";

import { PaperRecordDialog } from "./paper-record-dialog";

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

const b = en.BrokerageAgreement;
const p = b.paperRecord;
const STATEMENT_VERSION = "brokerage-paper-record-2026-12";
const SERVER_TEXT = "server text that is never shown";

const statementOf = (versionNo: number, unit: string) =>
  `I compared the signed paper document with version ${versionNo} of this agreement for unit ${unit}.`;

function detailOf(agreementId: string, unitCode: string | null, versionNo: number, dataVersion: number): BrokerageAgreementDetail {
  return {
    agreementId,
    unitCode,
    status: "AWAITING_CONFIRMATION",
    transactionType: "LONG_TERM_RENT",
    dataVersion,
    viewerIsAssignedSale: true,
    paperRecordStatement: { version: STATEMENT_VERSION, text: statementOf(versionNo, unitCode ?? "this unit") },
    versions: [
      {
        versionNo,
        status: "AWAITING_OWNER",
        startDate: "2027-01-01",
        endDate: "2027-06-30",
        sentAt: "2026-12-08T03:00:00Z",
        answerBy: "2026-12-15T03:00:00Z",
      },
    ],
  };
}

function partOf(detail: BrokerageAgreementDetail): PaperRecordPart {
  const part = paperRecordPart(detail);
  if (part === null) throw new Error("expected a version awaiting its signed agreement");
  return part;
}

const row = (agreementId: string, unitCode: string | null, versionNo: number): BrokerageAgreementListItem => ({
  agreementId,
  unitCode,
  status: "AWAITING_CONFIRMATION",
  latestVersionNo: versionNo,
  latestVersionStatus: "AWAITING_OWNER",
});

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, replayed: false, data });
const recorded: ApiResult<undefined> = { ok: true, status: 204, replayed: false, data: undefined };
const http = (status: number, code: string, extra: { fields?: string[]; correlationId?: string } = {}): ApiResult<never> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: (extra.fields ?? []).map((field) => ({ field, message: SERVER_TEXT })),
  ...(extra.correlationId === undefined ? {} : { correlationId: extra.correlationId }),
});

const CURRENT = partOf(detailOf("A1", "TD-1", 2, 7));

function renderDialog(part: PaperRecordPart = CURRENT) {
  const props = { onClose: vi.fn(), onRecorded: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PaperRecordDialog part={part} {...props} />
    </NextIntlClientProvider>,
  );
  return { ...view, props };
}

const dialog = () => screen.getByRole("dialog", { name: p.dialogTitle });
const recordButton = () => within(dialog()).getByRole("button", { name: p.submit }) as HTMLButtonElement;
const radio = (name: string) => within(dialog()).getByRole("radio", { name }) as HTMLInputElement;
const box = (versionNo: number) =>
  within(dialog()).getByRole("checkbox", { name: `I make the statement above for version ${versionNo}.` }) as HTMLInputElement;
const group = (name: string) => within(dialog()).getByRole("group", { name });

/** Types the document's values as a Sale would, with spaces around some. */
function fillDocument() {
  const type = (label: string, value: string) => fireEvent.change(within(dialog()).getByLabelText(label), { target: { value } });
  type(p.number, "  HDMG-E2E/001 ");
  type(p.signedOn, "2026-12-08");
  type(p.ownerSignatoryName, "Tran Thi B ");
  type(p.sunvibeSignatoryName, " Nguyen Van A");
  type(p.sunvibeSignatoryTitle, "Director");
}

const DOCUMENT = {
  type: "CONTRACT",
  number: "HDMG-E2E/001",
  signedOn: "2026-12-08",
  ownerSignatoryName: "Tran Thi B",
  sunvibeSignatoryName: "Nguyen Van A",
  sunvibeSignatoryTitle: "Director",
} as const;

/** Opens the candidates and adds the one whose label is `label`. */
async function addCandidate(label: string) {
  if (within(dialog()).queryByRole("list", { name: p.addAnother }) === null) {
    fireEvent.click(within(dialog()).getByRole("button", { name: p.addAnother }));
  }
  const list = await within(dialog()).findByRole("list", { name: p.addAnother });
  const item = within(list).getByText(label).closest("li") as HTMLElement;
  fireEvent.click(within(item).getByRole("button", { name: p.add }));
}

/** Clicks "Record" once the last record has ended, and waits until this one has been sent and refused. */
async function recordOnce() {
  const before = vi.mocked(recordPaper).mock.calls.length;
  await waitFor(() => expect(recordButton().disabled).toBe(false));
  fireEvent.click(recordButton());
  await waitFor(() => expect(recordPaper).toHaveBeenCalledTimes(before + 1));
  await waitFor(() => expect(recordButton().disabled).toBe(false));
}

/** Clicks "Record" once it is enabled and waits for the 204 to hand back; the dialog stays disabled after it. */
async function recordAccepted(onRecorded: () => void) {
  await waitFor(() => expect(recordButton().disabled).toBe(false));
  fireEvent.click(recordButton());
  await waitFor(() => expect(onRecorded).toHaveBeenCalledTimes(1));
  expect(recordButton().disabled).toBe(true);
  expect(recordPaper).toHaveBeenCalledTimes(1);
}

describe("PaperRecordDialog (brokerage-agreement E05-S11, US-2 AC-1, AC-4, S11-D3, S11-D4, UF-2, UF-8)", () => {
  beforeEach(() => {
    for (const call of [getAgreement, listAgreements, recordPaper]) vi.mocked(call).mockReset();
  });

  it("paperRecordDialog_pickedVersions_oneRequestAllTicked: this version and a picked one are each shown in full with their own statement box; Record waits for every box and sends one request with both in the order shown", async () => {
    const page: BrokerageAgreementPage = { items: [row("A1", "TD-1", 2), row("A2", "TD-2", 3)] };
    vi.mocked(listAgreements).mockResolvedValue(ok(page));
    vi.mocked(getAgreement).mockResolvedValue(ok(detailOf("A2", "TD-2", 3, 4)));
    let answer: (result: ApiResult<undefined>) => void = () => undefined;
    vi.mocked(recordPaper).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { props } = renderDialog();

    const current = group("Version 2, unit TD-1");
    expect(within(current).getByText(statementOf(2, "TD-1"))).toBeTruthy();
    expect(within(current).getByText(b.terms.rental)).toBeTruthy();
    expect(within(current).getByText(b.fee.title)).toBeTruthy();
    expect(radio(p.CONTRACT).checked).toBe(true);
    fillDocument();

    fireEvent.click(within(dialog()).getByRole("button", { name: p.addAnother }));
    const list = await within(dialog()).findByRole("list", { name: p.addAnother });
    expect(vi.mocked(listAgreements).mock.calls.map(([query]) => query)).toEqual([PAPER_CANDIDATES_QUERY]);
    // The current agreement is not offered.
    expect(within(list).getAllByRole("listitem").map((item) => item.firstChild?.textContent)).toEqual(["Version 3, unit TD-2"]);
    await addCandidate("Version 3, unit TD-2");

    const picked = await waitFor(() => group("Version 3, unit TD-2"));
    expect(vi.mocked(getAgreement).mock.calls.map(([id]) => id)).toEqual(["A2"]);
    expect(within(picked).getByText(statementOf(3, "TD-2"))).toBeTruthy();
    expect(within(picked).getByText(b.terms.rental)).toBeTruthy();
    expect(within(picked).getByText(b.fee.title)).toBeTruthy();

    expect(recordButton().disabled).toBe(true);
    fireEvent.click(box(2));
    expect(recordButton().disabled).toBe(true);
    fireEvent.click(box(3));
    expect(recordButton().disabled).toBe(false);

    fireEvent.click(recordButton());
    await waitFor(() => expect(recordPaper).toHaveBeenCalledTimes(1));
    expect(vi.mocked(recordPaper).mock.calls[0]?.[0]).toStrictEqual({
      statementVersion: STATEMENT_VERSION,
      document: DOCUMENT,
      versions: [
        { agreementId: "A1", versionNo: 2, expectedDataVersion: 7 },
        { agreementId: "A2", versionNo: 3, expectedDataVersion: 4 },
      ],
    });
    expect(recordButton().disabled).toBe(true);

    answer(recorded);
    await waitFor(() => expect(props.onRecorded).toHaveBeenCalledTimes(1));
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("paperRecordDialog_doubleClick_oneRequest: submits and clicks before the dialog renders again send one request; Keep it is disabled meanwhile", async () => {
    let answer: (result: ApiResult<undefined>) => void = () => undefined;
    vi.mocked(recordPaper).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { props } = renderDialog();
    fillDocument();
    fireEvent.click(box(2));

    const formElement = recordButton().closest("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(formElement);
      fireEvent.submit(formElement);
    });
    fireEvent.click(recordButton());
    fireEvent.click(recordButton());
    fireEvent.dblClick(recordButton());

    await waitFor(() => expect(recordPaper).toHaveBeenCalledTimes(1));
    const keep = within(dialog()).getByRole("button", { name: p.keep }) as HTMLButtonElement;
    expect(keep.disabled).toBe(true);
    fireEvent.click(keep);
    expect(props.onClose).not.toHaveBeenCalled();

    answer(recorded);
    await waitFor(() => expect(props.onRecorded).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(recordPaper).toHaveBeenCalledTimes(1);
  });

  it("paperRecordDialog_candidateDetailFails_notOffered: a picked version whose detail cannot be read, or no longer awaits its signed agreement, shows the error, has no box and holds Record until removed", async () => {
    vi.mocked(listAgreements).mockResolvedValue(ok({ items: [row("A2", "TD-2", 3), row("A3", null, 2)] }));
    vi.mocked(getAgreement).mockImplementation(async (agreementId: string) =>
      agreementId === "A2"
        ? http(500, "INTERNAL_ERROR", { correlationId: "corr-00000001" })
        : ok({ ...detailOf("A3", null, 2, 5), paperRecordStatement: null }),
    );
    vi.mocked(recordPaper).mockResolvedValue(recorded);
    const { props } = renderDialog();
    fillDocument();
    fireEvent.click(box(2));

    await addCandidate("Version 3, unit TD-2");
    const failed = await waitFor(() => {
      const block = group("Version 3, unit TD-2");
      expect(within(block).getByText(p.candidateFailed)).toBeTruthy();
      return block;
    });
    expect(within(failed).queryByRole("checkbox")).toBeNull();
    await addCandidate("Version 2, a unit with no code");
    const stale = await waitFor(() => {
      const block = group("Version 2, a unit with no code");
      expect(within(block).getByText(p.candidateFailed)).toBeTruthy();
      return block;
    });
    expect(within(stale).queryByRole("checkbox")).toBeNull();
    expect(recordButton().disabled).toBe(true);

    fireEvent.click(within(failed).getByRole("button", { name: p.remove }));
    fireEvent.click(within(stale).getByRole("button", { name: p.remove }));
    expect(within(dialog()).queryByRole("group", { name: "Version 3, unit TD-2" })).toBeNull();

    await recordAccepted(props.onRecorded);
    expect(vi.mocked(recordPaper).mock.calls[0]?.[0].versions).toEqual([{ agreementId: "A1", versionNo: 2, expectedDataVersion: 7 }]);
  });

  it("paperRecordDialog_pickOfAnotherSale_saysWhoRecords: a picked version of a lead assigned to someone else says that only its Sale records it, has no box and holds Record until removed, so the server never refuses the whole record for it (SV-366)", async () => {
    vi.mocked(listAgreements).mockResolvedValue(ok({ items: [row("A2", "TD-2", 3)] }));
    vi.mocked(getAgreement).mockResolvedValue(ok({ ...detailOf("A2", "TD-2", 3, 4), viewerIsAssignedSale: false }));
    vi.mocked(recordPaper).mockResolvedValue(recorded);
    const { props } = renderDialog();
    fillDocument();
    fireEvent.click(box(2));

    await addCandidate("Version 3, unit TD-2");
    const refused = await waitFor(() => {
      const block = group("Version 3, unit TD-2");
      expect(within(block).getByText(p.errors.notAssignee)).toBeTruthy();
      return block;
    });
    expect(within(refused).queryByText(p.candidateFailed)).toBeNull();
    expect(within(refused).queryByRole("checkbox")).toBeNull();
    expect(recordButton().disabled).toBe(true);

    fireEvent.click(within(refused).getByRole("button", { name: p.remove }));
    await recordAccepted(props.onRecorded);
    expect(vi.mocked(recordPaper).mock.calls[0]?.[0].versions).toEqual([{ agreementId: "A1", versionNo: 2, expectedDataVersion: 7 }]);
  });

  it("paperRecordDialog_typedValues_neverInStorageOrAddress: the document's number, date and signatories stay in the dialog: typing and a refused record write no storage and leave the address as it was (BR-17)", async () => {
    vi.mocked(recordPaper).mockResolvedValue(http(500, "INTERNAL_ERROR"));
    const spies = [
      vi.spyOn(Storage.prototype, "setItem"),
      vi.spyOn(window.history, "pushState"),
      vi.spyOn(window.history, "replaceState"),
    ];
    const address = window.location.href;
    try {
      renderDialog();
      fillDocument();
      fireEvent.click(box(2));
      await recordOnce();

      expect(vi.mocked(recordPaper).mock.calls[0]?.[0].document).toEqual(DOCUMENT);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect({ local: localStorage.length, session: sessionStorage.length }).toEqual({ local: 0, session: 0 });
      expect(window.location.href).toBe(address);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("paperRecordDialog_candidatesFail_errorThenRetryThenEmpty: the other versions that cannot be read say so without the server's text; Try again reads once more, says it loads, and an empty list says that none awaits; this version can still be recorded", async () => {
    vi.mocked(listAgreements).mockResolvedValueOnce(http(500, "INTERNAL_ERROR"));
    vi.mocked(recordPaper).mockResolvedValue(recorded);
    const { props } = renderDialog();
    fillDocument();
    fireEvent.click(box(2));

    fireEvent.click(within(dialog()).getByRole("button", { name: p.addAnother }));
    expect(await within(dialog()).findByText(p.candidatesFailed)).toBeTruthy();
    expect(within(dialog()).queryByText(SERVER_TEXT)).toBeNull();
    expect(within(dialog()).queryByText(p.candidatesEmpty)).toBeNull();
    expect(recordButton().disabled).toBe(false);

    // A read that throws ends like one that is refused.
    vi.mocked(listAgreements).mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(within(dialog()).getByRole("button", { name: p.retry }));
    expect(within(dialog()).getByRole("status").textContent).toBe(p.candidatesLoading);
    expect(within(dialog()).queryByText(p.candidatesFailed)).toBeNull();
    expect(await within(dialog()).findByText(p.candidatesFailed)).toBeTruthy();

    // Only this agreement awaits its record: nothing else is offered.
    vi.mocked(listAgreements).mockResolvedValueOnce(ok({ items: [row("A1", "TD-1", 2)] }));
    fireEvent.click(within(dialog()).getByRole("button", { name: p.retry }));
    expect(await within(dialog()).findByText(p.candidatesEmpty)).toBeTruthy();
    expect(within(dialog()).queryByRole("list", { name: p.addAnother })).toBeNull();
    expect(within(dialog()).queryByRole("button", { name: p.retry })).toBeNull();
    expect(listAgreements).toHaveBeenCalledTimes(3);

    await recordAccepted(props.onRecorded);
    expect(vi.mocked(recordPaper).mock.calls[0]?.[0].versions).toEqual([{ agreementId: "A1", versionNo: 2, expectedDataVersion: 7 }]);
  });

  it("paperRecordDialog_annexWithVersionOne_notOffered: an annex is not offered while a version 1 is recorded; chosen before one was added, it is refused in the dialog", async () => {
    const first = renderDialog(partOf(detailOf("A1", "TD-1", 1, 7)));
    expect(radio(p.CONTRACT).checked).toBe(true);
    expect(radio(p.ANNEX).disabled).toBe(true);
    first.unmount();

    vi.mocked(listAgreements).mockResolvedValue(ok({ items: [row("A3", "TD-3", 1)] }));
    vi.mocked(getAgreement).mockResolvedValue(ok(detailOf("A3", "TD-3", 1, 5)));
    vi.mocked(recordPaper).mockResolvedValue(recorded);
    const { props } = renderDialog();
    expect(radio(p.ANNEX).disabled).toBe(false);
    fireEvent.click(radio(p.ANNEX));
    fillDocument();
    fireEvent.click(box(2));
    await addCandidate("Version 1, unit TD-3");
    await waitFor(() => expect(radio(p.ANNEX).disabled).toBe(true));
    fireEvent.click(box(1));

    fireEvent.click(recordButton());
    expect(await within(dialog()).findByText(p.errors.documentType)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(radio(p.CONTRACT)));
    expect(recordPaper).not.toHaveBeenCalled();

    fireEvent.click(radio(p.CONTRACT));
    await recordAccepted(props.onRecorded);
    expect(vi.mocked(recordPaper).mock.calls[0]?.[0].document.type).toBe("CONTRACT");
  });

  it("paperRecordDialog_conflict_reloadNoticeNoServerText: a change made meanwhile shows the reload notice with Reload, never the server's text, and the dialog stays open", async () => {
    const { props } = renderDialog();
    fillDocument();
    fireEvent.click(box(2));

    for (const [answer, text] of [
      [http(409, "CONCURRENT_MODIFICATION", { fields: ["versions[0].expectedDataVersion"] }), p.errors.changed],
      [http(409, "AGREEMENT_NOT_AWAITING_PAPER_RECORD", { fields: ["versions[0]"] }), p.errors.changed],
      [http(409, "AGREEMENT_STATEMENT_OUTDATED"), p.errors.statementOutdated],
    ] as const) {
      vi.mocked(recordPaper).mockResolvedValueOnce(answer);
      await recordOnce();
      const alert = within(dialog()).getByRole("alert");
      expect(within(alert).getByText(text)).toBeTruthy();
      expect(screen.queryByText(SERVER_TEXT)).toBeNull();
      fireEvent.click(within(alert).getByRole("button", { name: p.reload }));
    }
    expect(props.onReload).toHaveBeenCalledTimes(3);
    expect(props.onRecorded).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(dialog()).toBeTruthy();
  });

  it("paperRecordDialog_refusals_eachItsText: every other answer shows its own text in the dialog, a version's by its label, a field's on the field", async () => {
    renderDialog();
    fillDocument();
    fireEvent.click(box(2));
    const alertText = () => within(dialog()).getByRole("alert").textContent;

    for (const [answer, text] of [
      [http(409, "AGREEMENT_PAPER_OWNERS_DIFFER"), p.errors.ownersDiffer],
      [http(403, "AGREEMENT_ASSIGNEE_ONLY"), p.errors.notAssignee],
      [http(404, "NOT_FOUND"), p.errors.notFound],
      [http(500, "INTERNAL_ERROR", { correlationId: "corr-00000009" }), `${en.BrokerageAgreement.unsure.unknown}Support code: corr-00000009`],
      [
        http(409, "AGREEMENT_NOT_ELIGIBLE", { fields: ["versions[0].reasonGroups.OWNER"] }),
        `Version 2, unit TD-1 cannot be recorded now:${b.eligibility.reasons.OWNER}`,
      ],
    ] as const) {
      vi.mocked(recordPaper).mockResolvedValueOnce(answer);
      await recordOnce();
      expect(alertText()).toBe(text);
      expect(within(dialog()).queryByRole("button", { name: p.reload })).toBeNull();
    }

    vi.mocked(recordPaper).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", { fields: ["document.number", "versions[0].versionNo"] }));
    await recordOnce();
    expect(alertText()).toBe("Version 2, unit TD-1 cannot be recorded with this document.");
    const number = within(dialog()).getByLabelText(p.number);
    expect(number.getAttribute("aria-invalid")).toBe("true");
    expect(within(dialog()).getByText(p.errors.characters)).toBeTruthy();
    expect(screen.queryByText(SERVER_TEXT)).toBeNull();
  });

  it("paperRecordDialog_browserChecks_fieldTexts: a missing or too long value is shown on its field and nothing is sent", async () => {
    renderDialog();
    fireEvent.click(box(2));
    fireEvent.click(recordButton());

    for (const text of [p.errors.number, p.errors.signedOn, p.errors.title]) {
      expect(await within(dialog()).findByText(text)).toBeTruthy();
    }
    expect(within(dialog()).getAllByText(p.errors.name)).toHaveLength(2);
    expect(recordPaper).not.toHaveBeenCalled();
  });
});
